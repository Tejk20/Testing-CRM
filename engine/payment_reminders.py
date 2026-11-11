from dataclasses import dataclass
from datetime import datetime, timedelta


@dataclass(frozen=True)
class ReminderPolicy:
    upcoming_lead_days: int = 3
    overdue_grace_days: int = 1
    customer_repeat_days: int = 7
    max_customer_reminders: int = 3
    accounts_escalation_days: int = 3
    accounts_repeat_days: int = 7


@dataclass(frozen=True)
class ReminderPlan:
    customer_template_key: str | None
    customer_idempotency_key: str | None
    escalate_accounts: bool
    accounts_idempotency_key: str | None


def _validate_datetime(value: datetime, field_name: str) -> None:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{field_name} must be timezone-aware.")


def _cooldown_elapsed(
    *,
    sent_count: int,
    last_sent_at: datetime | None,
    now: datetime,
    interval_days: int,
) -> bool:
    if sent_count == 0:
        return True
    if last_sent_at is None:
        return False
    _validate_datetime(last_sent_at, "last_sent_at")
    return now - last_sent_at >= timedelta(days=interval_days)


def plan_payment_reminders(
    *,
    invoice_id: str,
    payment_status: str,
    due_at: datetime,
    now: datetime,
    customer_reminders_sent: int,
    last_customer_reminder_at: datetime | None,
    accounts_escalations_sent: int,
    last_accounts_escalation_at: datetime | None,
    policy: ReminderPolicy = ReminderPolicy(),
) -> ReminderPlan | None:
    """Plan notifications from source-system invoice state without storing invoice data."""
    _validate_datetime(due_at, "due_at")
    _validate_datetime(now, "now")
    if due_at.utcoffset() != now.utcoffset():
        raise ValueError("due_at and now must use the same UTC offset.")
    if not invoice_id.strip():
        raise ValueError("invoice_id is required.")
    if min(customer_reminders_sent, accounts_escalations_sent) < 0:
        raise ValueError("Notification counts cannot be negative.")
    if min(
        policy.upcoming_lead_days,
        policy.overdue_grace_days,
        policy.customer_repeat_days,
        policy.accounts_escalation_days,
        policy.accounts_repeat_days,
    ) < 0 or policy.max_customer_reminders < 0:
        raise ValueError("Reminder policy values cannot be negative.")

    status = payment_status.strip().casefold()
    if status not in {"unpaid", "due", "overdue", "partially_paid"}:
        return None

    customer_template_key = None
    customer_idempotency_key = None
    elapsed = now - due_at
    if elapsed < timedelta(0) and -elapsed <= timedelta(days=policy.upcoming_lead_days):
        customer_template_key = "payment_upcoming_v1"
    elif elapsed >= timedelta(days=policy.overdue_grace_days):
        customer_template_key = "payment_overdue_v1"

    if (
        customer_template_key is not None
        and customer_reminders_sent < policy.max_customer_reminders
        and _cooldown_elapsed(
            sent_count=customer_reminders_sent,
            last_sent_at=last_customer_reminder_at,
            now=now,
            interval_days=policy.customer_repeat_days,
        )
    ):
        customer_idempotency_key = (
            f"payment-reminder:{invoice_id}:customer:{customer_reminders_sent + 1}"
        )
    else:
        customer_template_key = None

    escalation_due_at = due_at + timedelta(days=policy.accounts_escalation_days)
    escalate_accounts = now >= escalation_due_at and _cooldown_elapsed(
        sent_count=accounts_escalations_sent,
        last_sent_at=last_accounts_escalation_at,
        now=now,
        interval_days=policy.accounts_repeat_days,
    )
    accounts_idempotency_key = (
        f"payment-reminder:{invoice_id}:accounts:{accounts_escalations_sent + 1}"
        if escalate_accounts
        else None
    )

    if customer_template_key is None and not escalate_accounts:
        return None
    return ReminderPlan(
        customer_template_key=customer_template_key,
        customer_idempotency_key=customer_idempotency_key,
        escalate_accounts=escalate_accounts,
        accounts_idempotency_key=accounts_idempotency_key,
    )