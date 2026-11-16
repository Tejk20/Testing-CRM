"""Mock-only adapter that converts supplied receivables state into intents.

The adapter owns no payment data.  It accepts synthetic or backend-supplied
snapshots and produces safe notification/reminder intents for a workflow runner.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Iterable

from engine.payment_reminders import ReminderPlan, ReminderPolicy, plan_payment_reminders


@dataclass(frozen=True)
class ReceivableSnapshot:
    invoice_id: str
    payment_status: str
    due_at: datetime
    customer_reminders_sent: int = 0
    last_customer_reminder_at: datetime | None = None
    accounts_escalations_sent: int = 0
    last_accounts_escalation_at: datetime | None = None
    payment_id: str | None = None
    deal_id: str | None = None


@dataclass(frozen=True)
class ReceivablesIntent:
    intent_type: str
    invoice_id: str
    target_role: str
    idempotency_key: str
    template_key: str | None = None


class MockReceivablesAdapter:
    """An in-memory synthetic data adapter for demonstrations and unit tests."""

    def __init__(self, snapshots: Iterable[ReceivableSnapshot]) -> None:
        self._snapshots = tuple(snapshots)

    def snapshots(self) -> tuple[ReceivableSnapshot, ...]:
        return self._snapshots


def plan_receivables_intents(
    snapshots: Iterable[ReceivableSnapshot],
    *,
    now: datetime,
    policy: ReminderPolicy = ReminderPolicy(),
) -> tuple[ReceivablesIntent, ...]:
    """Return notification intents without sending messages or mutating payments."""
    intents: list[ReceivablesIntent] = []
    for snapshot in snapshots:
        status = snapshot.payment_status.strip().casefold()
        if status in {"pending_accounts_verification", "pending_verification"}:
            intents.append(
                ReceivablesIntent(
                    "pending_accounts_verification",
                    snapshot.invoice_id,
                    "accounts",
                    f"receivables:{snapshot.invoice_id}:accounts-verification",
                )
            )
            continue
        if status in {"pending_invoice", "invoice_pending"}:
            intents.append(
                ReceivablesIntent(
                    "pending_invoice_notification",
                    snapshot.invoice_id,
                    "accounts",
                    f"receivables:{snapshot.invoice_id}:pending-invoice",
                )
            )
            continue

        reminder = _reminder_plan(snapshot, now=now, policy=policy)
        if reminder is None:
            continue
        if reminder.customer_idempotency_key:
            intents.append(
                ReceivablesIntent(
                    "customer_payment_reminder",
                    snapshot.invoice_id,
                    "customer",
                    reminder.customer_idempotency_key,
                    reminder.customer_template_key,
                )
            )
        if reminder.escalate_accounts and reminder.accounts_idempotency_key:
            intents.append(
                ReceivablesIntent(
                    "accounts_payment_escalation",
                    snapshot.invoice_id,
                    "accounts",
                    reminder.accounts_idempotency_key,
                )
            )
    return tuple(intents)


def _reminder_plan(
    snapshot: ReceivableSnapshot,
    *,
    now: datetime,
    policy: ReminderPolicy,
) -> ReminderPlan | None:
    return plan_payment_reminders(
        invoice_id=snapshot.invoice_id,
        payment_status=snapshot.payment_status,
        due_at=snapshot.due_at,
        now=now,
        customer_reminders_sent=snapshot.customer_reminders_sent,
        last_customer_reminder_at=snapshot.last_customer_reminder_at,
        accounts_escalations_sent=snapshot.accounts_escalations_sent,
        last_accounts_escalation_at=snapshot.last_accounts_escalation_at,
        policy=policy,
    )
