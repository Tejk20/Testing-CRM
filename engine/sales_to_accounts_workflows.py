"""Provisional Sales-to-Accounts event-to-intent mappings.

The backend event contract is still draft.  These helpers deliberately create
in-memory intents only: they do not call an API, send a notification, verify a
payment, approve a payment, or create an invoice.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

from engine.workflow_automation import WorkflowDefinition, WorkflowEngine, WorkflowEvent


PAYMENT_SUBMITTED = "payment.submitted"
PAYMENT_VERIFIED = "payment.verified"
PAYMENT_APPROVED = "payment.approved"
PAYMENT_REJECTED = "payment.rejected"

_EXPECTED_STATUS = {
    PAYMENT_SUBMITTED: "PENDING_ACCOUNTS_VERIFICATION",
    PAYMENT_VERIFIED: "VERIFIED",
    PAYMENT_APPROVED: "APPROVED",
    PAYMENT_REJECTED: "REJECTED",
}


@dataclass(frozen=True)
class AutomationIntent:
    """A safe request for a later, authorized integration action."""

    action: str
    recipient_role: str
    event_id: str
    payment_id: str
    deal_id: str | None
    idempotency_key: str


def make_mock_payment_event(
    event_type: str,
    *,
    event_id: str,
    payment_id: str,
    deal_id: str | None = None,
    status: str | None = None,
    extra_payload: Mapping[str, object] | None = None,
) -> WorkflowEvent:
    """Build a contract-shaped event for local tests and dry-run demonstrations."""
    if event_type not in _EXPECTED_STATUS:
        raise ValueError(f"Unsupported mock payment event: {event_type!r}")
    payload: dict[str, object] = {
        "payment_id": payment_id,
        "status": status or _EXPECTED_STATUS[event_type],
    }
    if deal_id is not None:
        payload["deal_id"] = deal_id
    if extra_payload:
        payload.update(extra_payload)
    return WorkflowEvent(event_type=event_type, event_id=event_id, payload=payload)


def _required_string(event: WorkflowEvent, field_name: str) -> str:
    value = event.payload.get(field_name)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field_name} is required for the workflow intent")
    return value.strip()


def _intent(
    event: WorkflowEvent,
    *,
    action: str,
    recipient_role: str,
) -> AutomationIntent:
    if not event.event_id.strip():
        raise ValueError("event_id is required for the workflow intent")
    payment_id = _required_string(event, "payment_id")
    deal_value = event.payload.get("deal_id")
    deal_id = deal_value.strip() if isinstance(deal_value, str) and deal_value.strip() else None
    return AutomationIntent(
        action=action,
        recipient_role=recipient_role,
        event_id=event.event_id,
        payment_id=payment_id,
        deal_id=deal_id,
        idempotency_key=f"payment-workflow:{event.event_id}:{action}",
    )


def build_sales_to_accounts_engine() -> WorkflowEngine:
    """Create the non-mutating workflow map for the documented payment lifecycle."""
    engine = WorkflowEngine()
    engine.register_action(
        "notify_accounts",
        lambda event: _intent(event, action="notify_accounts", recipient_role="accounts"),
    )
    engine.register_action(
        "notify_sales",
        lambda event: _intent(event, action="notify_sales", recipient_role="sales"),
    )
    engine.register_action(
        "request_invoice_preparation",
        lambda event: _intent(
            event,
            action="request_invoice_preparation",
            recipient_role="accounts",
        ),
    )

    engine.register_workflow(
        WorkflowDefinition(
            name="payment-submitted-notifies-accounts",
            trigger=PAYMENT_SUBMITTED,
            action="notify_accounts",
            filters={"status": _EXPECTED_STATUS[PAYMENT_SUBMITTED]},
        )
    )
    engine.register_workflow(
        WorkflowDefinition(
            name="payment-verified-notifies-sales",
            trigger=PAYMENT_VERIFIED,
            action="notify_sales",
            filters={"status": _EXPECTED_STATUS[PAYMENT_VERIFIED]},
        )
    )
    engine.register_workflow(
        WorkflowDefinition(
            name="payment-approved-requests-invoice-preparation",
            trigger=PAYMENT_APPROVED,
            action="request_invoice_preparation",
            filters={"status": _EXPECTED_STATUS[PAYMENT_APPROVED]},
        )
    )
    engine.register_workflow(
        WorkflowDefinition(
            name="payment-rejected-notifies-sales",
            trigger=PAYMENT_REJECTED,
            action="notify_sales",
            filters={"status": _EXPECTED_STATUS[PAYMENT_REJECTED]},
        )
    )
    return engine
