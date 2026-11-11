import unittest
from datetime import datetime, timedelta, timezone

from engine.payment_reminders import plan_payment_reminders


class PaymentReminderTests(unittest.TestCase):
    def setUp(self):
        self.due_at = datetime(2026, 11, 20, 12, tzinfo=timezone.utc)
        self.base = {
            "invoice_id": "INV-1",
            "payment_status": "unpaid",
            "due_at": self.due_at,
            "customer_reminders_sent": 0,
            "last_customer_reminder_at": None,
            "accounts_escalations_sent": 0,
            "last_accounts_escalation_at": None,
        }

    def test_plans_upcoming_reminder_inside_configured_window(self):
        plan = plan_payment_reminders(
            **self.base,
            now=self.due_at - timedelta(days=2),
        )

        self.assertEqual(plan.customer_template_key, "payment_upcoming_v1")
        self.assertEqual(
            plan.customer_idempotency_key,
            "payment-reminder:INV-1:customer:1",
        )
        self.assertFalse(plan.escalate_accounts)

    def test_plans_overdue_reminder_and_accounts_escalation(self):
        plan = plan_payment_reminders(
            **self.base,
            now=self.due_at + timedelta(days=4),
        )

        self.assertEqual(plan.customer_template_key, "payment_overdue_v1")
        self.assertTrue(plan.escalate_accounts)
        self.assertEqual(
            plan.accounts_idempotency_key,
            "payment-reminder:INV-1:accounts:1",
        )

    def test_repeat_contact_waits_for_cooldown(self):
        last_sent = self.due_at + timedelta(days=2)
        plan = plan_payment_reminders(
            **{
                **self.base,
                "customer_reminders_sent": 1,
                "last_customer_reminder_at": last_sent,
                "accounts_escalations_sent": 1,
                "last_accounts_escalation_at": last_sent,
            },
            now=last_sent + timedelta(days=3),
        )

        self.assertIsNone(plan)

    def test_reminder_can_repeat_after_cooldown(self):
        last_sent = self.due_at + timedelta(days=2)
        plan = plan_payment_reminders(
            **{
                **self.base,
                "customer_reminders_sent": 1,
                "last_customer_reminder_at": last_sent,
            },
            now=last_sent + timedelta(days=8),
        )

        self.assertEqual(plan.customer_template_key, "payment_overdue_v1")
        self.assertEqual(
            plan.customer_idempotency_key,
            "payment-reminder:INV-1:customer:2",
        )

    def test_paid_or_unverified_payment_is_never_customer_reminded(self):
        for status in ("paid", "settled", "unverified", "pending_verification"):
            with self.subTest(status=status):
                plan = plan_payment_reminders(
                    **{**self.base, "payment_status": status},
                    now=self.due_at + timedelta(days=5),
                )
                self.assertIsNone(plan)

    def test_timezone_naive_timestamps_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "timezone-aware"):
            plan_payment_reminders(
                **{**self.base, "due_at": datetime(2026, 11, 20, 12)},
                now=self.due_at,
            )


if __name__ == "__main__":
    unittest.main()