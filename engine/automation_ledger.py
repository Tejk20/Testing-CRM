"""Automation-owned, SQLite-backed execution state.

This module deliberately stores only operation metadata.  It never stores a
customer payload, webhook URL, headers, response body, or credentials.
"""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta


PROCESSING_LEASE = timedelta(minutes=15)
FINAL_DELIVERY_STATES = frozenset({"sent", "delivered"})
NONFINAL_DELIVERY_STATES = frozenset({"queued", "processing", "provider_accepted"})


@dataclass(frozen=True)
class OperationClaim:
    """The result of atomically claiming an automation operation."""

    operation_key: str
    state: str
    attempt_number: int
    may_dispatch: bool
    reconcile_customer: bool = False
    reason: str | None = None


def ensure_automation_ledger(cursor: sqlite3.Cursor) -> None:
    """Create the automation-only operation and append-only event tables."""
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS automation_operations (
            operation_key TEXT PRIMARY KEY,
            workflow_name TEXT NOT NULL,
            template_key TEXT NOT NULL,
            state TEXT NOT NULL,
            awaiting_confirmation INTEGER NOT NULL DEFAULT 0,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            delivery_id TEXT,
            last_error_code TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    operation_columns = {
        row[1] for row in cursor.execute("PRAGMA table_info(automation_operations)")
    }
    if "awaiting_confirmation" not in operation_columns:
        cursor.execute(
            """
            ALTER TABLE automation_operations
            ADD COLUMN awaiting_confirmation INTEGER NOT NULL DEFAULT 0
            """
        )
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS automation_execution_events (
            event_id INTEGER PRIMARY KEY AUTOINCREMENT,
            operation_key TEXT NOT NULL,
            event_type TEXT NOT NULL,
            state TEXT NOT NULL,
            attempt_number INTEGER NOT NULL DEFAULT 0,
            error_code TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    cursor.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_automation_execution_events_operation
        ON automation_execution_events(operation_key, event_id)
        """
    )


def _timestamp(now: datetime | None = None) -> str:
    value = now or datetime.now(UTC)
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Automation ledger timestamps must be timezone-aware.")
    return value.astimezone(UTC).isoformat()


def _parse_timestamp(value: str) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        return None
    return parsed.astimezone(UTC)


def _record_event(
    cursor: sqlite3.Cursor,
    *,
    operation_key: str,
    event_type: str,
    state: str,
    attempt_number: int,
    created_at: str,
    error_code: str | None = None,
) -> None:
    cursor.execute(
        """
        INSERT INTO automation_execution_events (
            operation_key, event_type, state, attempt_number, error_code, created_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            operation_key,
            event_type,
            state,
            attempt_number,
            error_code,
            created_at,
        ),
    )


def _begin_write(conn: sqlite3.Connection) -> sqlite3.Cursor:
    conn.execute("BEGIN IMMEDIATE")
    return conn.cursor()


def claim_outbound_operation(
    conn: sqlite3.Connection,
    *,
    operation_key: str,
    template_key: str,
    now: datetime | None = None,
    processing_lease: timedelta = PROCESSING_LEASE,
) -> OperationClaim:
    """Claim one outbound operation without allowing concurrent duplicate sends."""
    now_value = now or datetime.now(UTC)
    created_at = _timestamp(now_value)
    cursor = _begin_write(conn)
    try:
        cursor.execute(
            """
            SELECT template_key, state, awaiting_confirmation, attempt_count, updated_at
            FROM automation_operations
            WHERE operation_key = ?
            """,
            (operation_key,),
        )
        row = cursor.fetchone()
        if row is None:
            cursor.execute(
                """
                INSERT INTO automation_operations (
                    operation_key, workflow_name, template_key, state,
                    awaiting_confirmation, attempt_count, created_at, updated_at
                ) VALUES (?, 'outbound_campaign', ?, 'queued', 0, 0, ?, ?)
                """,
                (operation_key, template_key, created_at, created_at),
            )
            _record_event(
                cursor,
                operation_key=operation_key,
                event_type="operation_created",
                state="queued",
                attempt_number=0,
                created_at=created_at,
            )
            stored_template, state, awaiting_confirmation, attempt_count, updated_at = (
                template_key,
                "queued",
                0,
                0,
                created_at,
            )
        else:
            stored_template, state, awaiting_confirmation, attempt_count, updated_at = row

        if stored_template != template_key:
            conn.commit()
            return OperationClaim(
                operation_key=operation_key,
                state=str(state),
                attempt_number=int(attempt_count),
                may_dispatch=False,
                reason="template_conflict",
            )

        if state in FINAL_DELIVERY_STATES:
            conn.commit()
            return OperationClaim(
                operation_key=operation_key,
                state=str(state),
                attempt_number=int(attempt_count),
                may_dispatch=False,
                reconcile_customer=True,
                reason="already_confirmed",
            )

        if awaiting_confirmation:
            conn.commit()
            return OperationClaim(
                operation_key=operation_key,
                state=str(state),
                attempt_number=int(attempt_count),
                may_dispatch=False,
                reason="awaiting_delivery_confirmation",
            )

        if state == "processing":
            last_updated = _parse_timestamp(str(updated_at))
            lease_expires_at = (
                last_updated + processing_lease if last_updated is not None else now_value
            )
            if now_value.astimezone(UTC) < lease_expires_at:
                conn.commit()
                return OperationClaim(
                    operation_key=operation_key,
                    state=state,
                    attempt_number=int(attempt_count),
                    may_dispatch=False,
                    reason="already_processing",
                )
            event_type = "stale_processing_reclaimed"
        else:
            event_type = "dispatch_claimed"

        next_attempt = int(attempt_count) + 1
        cursor.execute(
            """
            UPDATE automation_operations
            SET state = 'processing', awaiting_confirmation = 0, attempt_count = ?, last_error_code = NULL,
                updated_at = ?
            WHERE operation_key = ?
            """,
            (next_attempt, created_at, operation_key),
        )
        _record_event(
            cursor,
            operation_key=operation_key,
            event_type=event_type,
            state="processing",
            attempt_number=next_attempt,
            created_at=created_at,
        )
        conn.commit()
        return OperationClaim(
            operation_key=operation_key,
            state="processing",
            attempt_number=next_attempt,
            may_dispatch=True,
        )
    except Exception:
        conn.rollback()
        raise


def record_http_attempt(
    conn: sqlite3.Connection,
    *,
    operation_key: str,
    operation_attempt: int,
    http_attempt: int,
) -> None:
    created_at = _timestamp()
    cursor = _begin_write(conn)
    try:
        cursor.execute(
            """
            UPDATE automation_operations
            SET updated_at = ?
            WHERE operation_key = ?
            """,
            (created_at, operation_key),
        )
        _record_event(
            cursor,
            operation_key=operation_key,
            event_type="webhook_request_started",
            state="processing",
            attempt_number=operation_attempt,
            created_at=created_at,
            error_code=f"http_attempt_{http_attempt}",
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def record_transient_failure(
    conn: sqlite3.Connection,
    *,
    operation_key: str,
    operation_attempt: int,
    error_code: str,
) -> None:
    created_at = _timestamp()
    cursor = _begin_write(conn)
    try:
        _record_event(
            cursor,
            operation_key=operation_key,
            event_type="webhook_retry_scheduled",
            state="processing",
            attempt_number=operation_attempt,
            created_at=created_at,
            error_code=error_code,
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def record_delivery_state(
    conn: sqlite3.Connection,
    *,
    operation_key: str,
    operation_attempt: int,
    state: str,
    delivery_id: str | None = None,
    error_code: str | None = None,
) -> None:
    """Persist a classified outcome without retaining sensitive request/response data."""
    if state not in FINAL_DELIVERY_STATES | NONFINAL_DELIVERY_STATES | {"failed"}:
        raise ValueError(f"Unsupported automation delivery state: {state!r}")
    created_at = _timestamp()
    cursor = _begin_write(conn)
    try:
        awaiting_confirmation = int(state in NONFINAL_DELIVERY_STATES)
        cursor.execute(
            """
            UPDATE automation_operations
            SET state = ?, awaiting_confirmation = ?, delivery_id = ?, last_error_code = ?,
                updated_at = ?
            WHERE operation_key = ?
            """,
            (
                state,
                awaiting_confirmation,
                delivery_id,
                error_code,
                created_at,
                operation_key,
            ),
        )
        _record_event(
            cursor,
            operation_key=operation_key,
            event_type="delivery_state_recorded",
            state=state,
            attempt_number=operation_attempt,
            created_at=created_at,
            error_code=error_code,
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise
