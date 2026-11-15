"""Small, automation-owned trigger/action runtime for mocked workflows.

It persists only execution metadata.  Business records remain outside this
module and are supplied in event payloads by an adapter or future backend.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Iterable, Mapping
from contextlib import closing
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta


@dataclass(frozen=True)
class RetryPolicy:
    max_attempts: int = 3
    retry_delay_seconds: int = 60
    processing_lease_seconds: int = 900


@dataclass(frozen=True)
class AutomationEvent:
    event_id: str
    trigger_kind: str  # "event" or "schedule"
    trigger_name: str
    payload: Mapping[str, object]
    occurred_at: datetime


@dataclass(frozen=True)
class WorkflowRule:
    name: str
    trigger_kind: str
    trigger_name: str
    action_name: str
    conditions: Mapping[str, object] = field(default_factory=dict)
    cooldown_seconds: int = 0
    cooldown_scope_field: str = "invoice_id"
    retry_policy: RetryPolicy = RetryPolicy()


@dataclass(frozen=True)
class ActionPreview:
    action_name: str
    idempotency_key: str
    target: str


@dataclass(frozen=True)
class RuntimeExecution:
    workflow_name: str
    idempotency_key: str
    status: str
    action_preview: ActionPreview | None = None
    error_category: str | None = None


ActionHandler = Callable[[AutomationEvent, str], ActionPreview]


class TriggerActionRuntime:
    """SQLite-backed dispatch metadata with safe dry-run and retry handling."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        self._actions: dict[str, ActionHandler] = {}
        self._rules: list[WorkflowRule] = []

    def register_action(self, name: str, handler: ActionHandler) -> None:
        if not name.strip() or name in self._actions:
            raise ValueError("Action name is empty or already registered.")
        self._actions[name] = handler

    def register_rule(self, rule: WorkflowRule) -> None:
        if not rule.name.strip() or any(existing.name == rule.name for existing in self._rules):
            raise ValueError("Workflow name is empty or already registered.")
        if rule.trigger_kind not in {"event", "schedule"}:
            raise ValueError("trigger_kind must be event or schedule.")
        if rule.action_name not in self._actions:
            raise ValueError("Workflow references an unknown action.")
        if (
            rule.cooldown_seconds < 0
            or rule.retry_policy.max_attempts < 1
            or rule.retry_policy.retry_delay_seconds < 0
            or rule.retry_policy.processing_lease_seconds < 1
        ):
            raise ValueError("Retry policy and cooldown values are invalid.")
        self._rules.append(rule)

    def dispatch(self, event: AutomationEvent, *, dry_run: bool = True) -> tuple[RuntimeExecution, ...]:
        _validate_event(event)
        executions = []
        for rule in self._rules:
            if rule.trigger_kind != event.trigger_kind or rule.trigger_name != event.trigger_name:
                continue
            if any(event.payload.get(key) != value for key, value in rule.conditions.items()):
                continue
            executions.append(self._execute(rule, event, dry_run=dry_run))
        return tuple(executions)

    def run_scheduled(
        self,
        schedule_name: str,
        events: Iterable[AutomationEvent],
        *,
        dry_run: bool = True,
    ) -> tuple[RuntimeExecution, ...]:
        executions = []
        for event in events:
            if event.trigger_kind == "schedule" and event.trigger_name == schedule_name:
                executions.extend(self.dispatch(event, dry_run=dry_run))
        return tuple(executions)

    def execution_log(self) -> tuple[tuple[object, ...], ...]:
        with closing(sqlite3.connect(self.db_path)) as conn:
            _ensure_schema(conn)
            return tuple(
                conn.execute(
                    """
                    SELECT workflow_name, event_id, idempotency_key, status,
                           attempt_count, error_category
                    FROM automation_runtime_executions
                    ORDER BY created_at, idempotency_key
                    """
                ).fetchall()
            )

    def _execute(
        self,
        rule: WorkflowRule,
        event: AutomationEvent,
        *,
        dry_run: bool,
    ) -> RuntimeExecution:
        now = event.occurred_at.astimezone(UTC)
        idempotency_key = f"{rule.name}:{event.event_id}:{rule.action_name}"
        scope_key = str(event.payload.get(rule.cooldown_scope_field) or event.event_id)
        with closing(sqlite3.connect(self.db_path)) as conn:
            _ensure_schema(conn)
            claim = _claim_execution(
                conn,
                rule=rule,
                event=event,
                idempotency_key=idempotency_key,
                scope_key=scope_key,
                now=now,
                dry_run=dry_run,
            )
            if claim is not None:
                return claim

            if dry_run:
                preview = ActionPreview(
                    action_name=rule.action_name,
                    idempotency_key=idempotency_key,
                    target="dry_run",
                )
                _finish_execution(
                    conn,
                    idempotency_key=idempotency_key,
                    status="dry_run",
                    now=now,
                    cooldown_seconds=rule.cooldown_seconds,
                )
                return RuntimeExecution(rule.name, idempotency_key, "dry_run", preview)

            try:
                preview = self._actions[rule.action_name](event, idempotency_key)
            except Exception as exc:
                return _record_action_failure(
                    conn,
                    rule=rule,
                    idempotency_key=idempotency_key,
                    now=now,
                    error_category=type(exc).__name__,
                )
            _finish_execution(
                conn,
                idempotency_key=idempotency_key,
                status="succeeded",
                now=now,
                cooldown_seconds=rule.cooldown_seconds,
            )
            return RuntimeExecution(rule.name, idempotency_key, "succeeded", preview)


def _ensure_schema(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS automation_runtime_executions (
            idempotency_key TEXT PRIMARY KEY,
            workflow_name TEXT NOT NULL,
            event_id TEXT NOT NULL,
            scope_key TEXT NOT NULL,
            status TEXT NOT NULL,
            attempt_count INTEGER NOT NULL,
            next_retry_at TEXT,
            processing_until TEXT,
            cooldown_until TEXT,
            error_category TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS automation_runtime_logs (
            log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            idempotency_key TEXT NOT NULL,
            status TEXT NOT NULL,
            error_category TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    columns = {
        row[1]
        for row in conn.execute("PRAGMA table_info(automation_runtime_executions)")
    }
    if "processing_until" not in columns:
        conn.execute(
            "ALTER TABLE automation_runtime_executions ADD COLUMN processing_until TEXT"
        )
    conn.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_runtime_cooldown
        ON automation_runtime_executions(workflow_name, scope_key, cooldown_until)
        """
    )
    conn.commit()


def _timestamp(value: datetime) -> str:
    return value.astimezone(UTC).isoformat()


def _parse_timestamp(value: str | None) -> datetime | None:
    if not value:
        return None
    parsed = datetime.fromisoformat(value)
    return parsed.astimezone(UTC) if parsed.tzinfo else None


def _log(conn: sqlite3.Connection, key: str, status: str, now: datetime, error: str | None = None) -> None:
    conn.execute(
        """
        INSERT INTO automation_runtime_logs (idempotency_key, status, error_category, created_at)
        VALUES (?, ?, ?, ?)
        """,
        (key, status, error, _timestamp(now)),
    )


def _claim_execution(
    conn: sqlite3.Connection,
    *,
    rule: WorkflowRule,
    event: AutomationEvent,
    idempotency_key: str,
    scope_key: str,
    now: datetime,
    dry_run: bool,
) -> RuntimeExecution | None:
    conn.execute("BEGIN IMMEDIATE")
    try:
        existing = conn.execute(
            """
            SELECT status, attempt_count, next_retry_at, processing_until
            FROM automation_runtime_executions WHERE idempotency_key = ?
            """,
            (idempotency_key,),
        ).fetchone()
        if existing:
            status, attempts, next_retry_at, processing_until = existing
            retry_at = _parse_timestamp(next_retry_at)
            lease_until = _parse_timestamp(processing_until)
            if status == "succeeded" or (status == "dry_run" and dry_run):
                conn.commit()
                return RuntimeExecution(rule.name, idempotency_key, "duplicate_suppressed")
            if status == "processing" and lease_until and now < lease_until:
                conn.commit()
                return RuntimeExecution(rule.name, idempotency_key, "processing")
            if int(attempts) >= rule.retry_policy.max_attempts:
                conn.commit()
                return RuntimeExecution(rule.name, idempotency_key, "retry_exhausted")
            if retry_at and now < retry_at:
                conn.commit()
                return RuntimeExecution(rule.name, idempotency_key, "retry_scheduled")
            next_attempt = int(attempts) + 1
            conn.execute(
                """
                UPDATE automation_runtime_executions
                SET status = 'processing', attempt_count = ?, next_retry_at = NULL,
                    processing_until = ?, error_category = NULL, updated_at = ?
                WHERE idempotency_key = ?
                """,
                (
                    next_attempt,
                    _timestamp(now + timedelta(seconds=rule.retry_policy.processing_lease_seconds)),
                    _timestamp(now),
                    idempotency_key,
                ),
            )
        else:
            cooldown = conn.execute(
                """
                SELECT cooldown_until FROM automation_runtime_executions
                WHERE workflow_name = ? AND scope_key = ?
                  AND status = 'succeeded'
                ORDER BY cooldown_until DESC LIMIT 1
                """,
                (rule.name, scope_key),
            ).fetchone()
            cooldown_until = _parse_timestamp(cooldown[0]) if cooldown else None
            if cooldown_until and now < cooldown_until:
                conn.commit()
                return RuntimeExecution(rule.name, idempotency_key, "cooldown_suppressed")
            conn.execute(
                """
                INSERT INTO automation_runtime_executions (
                    idempotency_key, workflow_name, event_id, scope_key, status,
                    attempt_count, processing_until, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'processing', 1, ?, ?, ?)
                """,
                (
                    idempotency_key,
                    rule.name,
                    event.event_id,
                    scope_key,
                    _timestamp(now + timedelta(seconds=rule.retry_policy.processing_lease_seconds)),
                    _timestamp(now),
                    _timestamp(now),
                ),
            )
        _log(conn, idempotency_key, "processing", now)
        conn.commit()
        return None
    except Exception:
        conn.rollback()
        raise


def _finish_execution(
    conn: sqlite3.Connection,
    *,
    idempotency_key: str,
    status: str,
    now: datetime,
    cooldown_seconds: int,
) -> None:
    cooldown_until = _timestamp(now + timedelta(seconds=cooldown_seconds)) if cooldown_seconds else None
    conn.execute(
        """
        UPDATE automation_runtime_executions
        SET status = ?, processing_until = NULL, cooldown_until = ?, updated_at = ?
        WHERE idempotency_key = ?
        """,
        (status, cooldown_until, _timestamp(now), idempotency_key),
    )
    _log(conn, idempotency_key, status, now)
    conn.commit()


def _record_action_failure(
    conn: sqlite3.Connection,
    *,
    rule: WorkflowRule,
    idempotency_key: str,
    now: datetime,
    error_category: str,
) -> RuntimeExecution:
    attempts = conn.execute(
        "SELECT attempt_count FROM automation_runtime_executions WHERE idempotency_key = ?",
        (idempotency_key,),
    ).fetchone()[0]
    if int(attempts) < rule.retry_policy.max_attempts:
        status = "retry_scheduled"
        retry_at = _timestamp(now + timedelta(seconds=rule.retry_policy.retry_delay_seconds))
    else:
        status = "retry_exhausted"
        retry_at = None
    conn.execute(
        """
        UPDATE automation_runtime_executions
        SET status = ?, next_retry_at = ?, processing_until = NULL,
            error_category = ?, updated_at = ?
        WHERE idempotency_key = ?
        """,
        (status, retry_at, error_category, _timestamp(now), idempotency_key),
    )
    _log(conn, idempotency_key, status, now, error_category)
    conn.commit()
    return RuntimeExecution(rule.name, idempotency_key, status, error_category=error_category)


def _validate_event(event: AutomationEvent) -> None:
    if not event.event_id.strip() or not event.trigger_name.strip():
        raise ValueError("event_id and trigger_name are required.")
    if event.trigger_kind not in {"event", "schedule"}:
        raise ValueError("trigger_kind must be event or schedule.")
    if event.occurred_at.tzinfo is None or event.occurred_at.utcoffset() is None:
        raise ValueError("occurred_at must be timezone-aware.")
