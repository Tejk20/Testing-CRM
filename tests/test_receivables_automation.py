import unittest
from datetime import UTC, datetime, timedelta

from engine.payment_reminders import ReminderPolicy
from engine.receivables_automation import (
    MockReceivablesAdapter,
    ReceivableSnapshot,
    plan_receivables_intents,
)


class ReceivablesAutomationTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 11, 12, 9, 0, tzinfo=UTC)
        self.policy = ReminderPolicy(
            upcoming_lead_days=3,
            overdue_grace_days=1,
            customer_repeat_days=7,
            max_customer_reminders=3,
            accounts_escalation_days=3,
            accounts_repeat_days=7,
        )

    def plan(self, *snapshots):
        return plan_receivables_intents(snapshots, now=self.now, policy=self.policy)

    def test_upcoming_and_overdue_customer_reminders_are_planned(self):
        intents = self.plan(
            ReceivableSnapshot("inv-upcoming", "unpaid", self.now + timedelta(days=2)),
            ReceivableSnapshot("inv-overdue", "overdue", self.now - timedelta(days=2)),
        )

        self.assertEqual(
            [(item.invoice_id, item.template_key) for item in intents],
            [
                ("inv-upcoming", "payment_upcoming_v1"),
                ("inv-overdue", "payment_overdue_v1"),
            ],
        )

    def test_overdue_accounts_escalation_uses_configured_cooldown_key(self):
        intents = self.plan(
            ReceivableSnapshot("inv-escalate", "overdue", self.now - timedelta(days=4))
        )

        self.assertEqual(len(intents), 2)
        escalation = intents[1]
        self.assertEqual((escalation.intent_type, escalation.target_role), ("accounts_payment_escalation", "accounts"))
        self.assertEqual(escalation.idempotency_key, "payment-reminder:inv-escalate:accounts:1")

    def test_pending_states_notify_accounts_without_customer_email(self):
        intents = self.plan(
            ReceivableSnapshot("inv-verify", "PENDING_ACCOUNTS_VERIFICATION", self.now),
            ReceivableSnapshot("inv-invoice", "pending_invoice", self.now),
        )

        self.assertEqual(
            [(item.intent_type, item.target_role) for item in intents],
            [
                ("pending_accounts_verification", "accounts"),
                ("pending_invoice_notification", "accounts"),
            ],
        )

    def test_paid_state_has_no_intent(self):
        self.assertEqual(
            self.plan(ReceivableSnapshot("inv-paid", "paid", self.now - timedelta(days=10))),
            (),
        )

    def test_mock_adapter_preserves_synthetic_snapshots(self):
        snapshot = ReceivableSnapshot("inv-demo", "unpaid", self.now + timedelta(days=1))
        self.assertEqual(MockReceivablesAdapter([snapshot]).snapshots(), (snapshot,))


if __name__ == "__main__":
    unittest.main()
