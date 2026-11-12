"""Run the Sprint 2 local demonstration with synthetic data only.

This script never reads credentials, calls Make.com, sends email, or mutates
payment/invoice records.  It prints only local mock outputs.
"""

from __future__ import annotations

import json
import tempfile
from dataclasses import asdict
from datetime import UTC, datetime, timedelta

from engine.llm_campaigns import LLMConfiguration, generate_campaign_email
from engine.receivables_automation import ReceivableSnapshot, plan_receivables_intents
from engine.sales_to_accounts_workflows import (
    PAYMENT_APPROVED,
    PAYMENT_REJECTED,
    PAYMENT_SUBMITTED,
    build_sales_to_accounts_engine,
    make_mock_payment_event,
)
from engine.trigger_action_framework import (
    ActionPreview,
    AutomationEvent,
    TriggerActionRuntime,
    WorkflowRule,
)


def run_demo() -> dict[str, object]:
    now = datetime(2026, 11, 14, 9, 0, tzinfo=UTC)
    customer = {
        "name": "Demo Traveller",
        "email": "demo@example.test",
        "preferred_destination": "Kyoto",
        "last_booking_date": "2026-04-12",
        "loyalty_tier": "Gold",
        "interests": "gardens and food tours",
    }
    campaign = generate_campaign_email(
        customer=customer,
        template_key="loyalty_appreciation_v1",
        configuration=LLMConfiguration(provider="mock", model="local-demo-v1"),
    )
    receivables = plan_receivables_intents(
        (
            ReceivableSnapshot("inv-upcoming", "unpaid", now + timedelta(days=2)),
            ReceivableSnapshot("inv-overdue", "overdue", now - timedelta(days=4)),
            ReceivableSnapshot("inv-verify", "pending_accounts_verification", now),
        ),
        now=now,
    )

    payment_engine = build_sales_to_accounts_engine()
    payment_results = []
    for event_type, event_id in (
        (PAYMENT_SUBMITTED, "evt-demo-submitted"),
        (PAYMENT_REJECTED, "evt-demo-rejected"),
        (PAYMENT_APPROVED, "evt-demo-approved"),
    ):
        result = payment_engine.dispatch(
            make_mock_payment_event(event_type, event_id=event_id, payment_id="payment-demo")
        )[0]
        payment_results.append(asdict(result.result))

    with tempfile.TemporaryDirectory() as temp_dir:
        runtime = TriggerActionRuntime(f"{temp_dir}/runtime.db")
        runtime.register_action(
            "create_reminder_intent",
            lambda _event, key: ActionPreview("create_reminder_intent", key, "customer"),
        )
        runtime.register_rule(
            WorkflowRule(
                "scheduled-overdue-reminder",
                "schedule",
                "daily-receivables",
                "create_reminder_intent",
                conditions={"status": "overdue"},
            )
        )
        scheduled = runtime.run_scheduled(
            "daily-receivables",
            (
                AutomationEvent(
                    "evt-demo-overdue",
                    "schedule",
                    "daily-receivables",
                    {"invoice_id": "inv-overdue", "status": "overdue"},
                    now,
                ),
            ),
            dry_run=True,
        )

    return {
        "mode": "local_mock_only",
        "campaign": asdict(campaign),
        "receivables_intents": [asdict(intent) for intent in receivables],
        "payment_workflow_intents": payment_results,
        "scheduled_trigger": [asdict(execution) for execution in scheduled],
    }


if __name__ == "__main__":
    print(json.dumps(run_demo(), indent=2, sort_keys=True))
