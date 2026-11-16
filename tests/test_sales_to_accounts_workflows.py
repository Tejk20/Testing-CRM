import unittest

from engine.sales_to_accounts_workflows import (
    PAYMENT_APPROVED,
    PAYMENT_REJECTED,
    PAYMENT_SUBMITTED,
    PAYMENT_VERIFIED,
    build_sales_to_accounts_engine,
    make_mock_payment_event,
)


class SalesToAccountsWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.engine = build_sales_to_accounts_engine()

    def test_submitted_payment_creates_an_accounts_notification_intent(self):
        event = make_mock_payment_event(
            PAYMENT_SUBMITTED,
            event_id="evt-submitted-1",
            payment_id="payment-1",
            deal_id="deal-1",
        )

        result = self.engine.dispatch(event)

        self.assertEqual(len(result), 1)
        self.assertTrue(result[0].succeeded)
        intent = result[0].result
        self.assertEqual((intent.action, intent.recipient_role), ("notify_accounts", "accounts"))
        self.assertEqual(intent.idempotency_key, "payment-workflow:evt-submitted-1:notify_accounts")

    def test_verified_and_rejected_events_notify_sales_without_financial_mutations(self):
        verified = self.engine.dispatch(
            make_mock_payment_event(
                PAYMENT_VERIFIED,
                event_id="evt-verified-1",
                payment_id="payment-1",
            )
        )
        rejected = self.engine.dispatch(
            make_mock_payment_event(
                PAYMENT_REJECTED,
                event_id="evt-rejected-1",
                payment_id="payment-1",
            )
        )

        self.assertEqual(verified[0].result.action, "notify_sales")
        self.assertEqual(rejected[0].result.action, "notify_sales")
        self.assertEqual(verified[0].result.recipient_role, "sales")
        self.assertEqual(rejected[0].result.recipient_role, "sales")

    def test_only_approved_payment_requests_invoice_preparation(self):
        approved = self.engine.dispatch(
            make_mock_payment_event(
                PAYMENT_APPROVED,
                event_id="evt-approved-1",
                payment_id="payment-1",
            )
        )
        submitted = self.engine.dispatch(
            make_mock_payment_event(
                PAYMENT_SUBMITTED,
                event_id="evt-submitted-2",
                payment_id="payment-2",
            )
        )

        self.assertEqual(approved[0].result.action, "request_invoice_preparation")
        self.assertNotEqual(submitted[0].result.action, "request_invoice_preparation")

    def test_wrong_status_does_not_create_an_intent(self):
        result = self.engine.dispatch(
            make_mock_payment_event(
                PAYMENT_APPROVED,
                event_id="evt-approved-wrong-status",
                payment_id="payment-1",
                status="VERIFIED",
            )
        )

        self.assertEqual(result, ())

    def test_duplicate_mock_event_uses_the_same_downstream_idempotency_key(self):
        event = make_mock_payment_event(
            PAYMENT_SUBMITTED,
            event_id="evt-duplicate-1",
            payment_id="payment-1",
        )

        first = self.engine.dispatch(event)
        second = self.engine.dispatch(event)

        self.assertEqual(first[0].result.idempotency_key, second[0].result.idempotency_key)
        self.assertEqual(
            first[0].result.idempotency_key,
            "payment-workflow:evt-duplicate-1:notify_accounts",
        )

    def test_missing_payment_id_fails_safely(self):
        result = self.engine.dispatch(
            make_mock_payment_event(
                PAYMENT_SUBMITTED,
                event_id="evt-missing-payment",
                payment_id="",
            )
        )

        self.assertFalse(result[0].succeeded)
        self.assertEqual(result[0].error, "Action failed (ValueError).")


if __name__ == "__main__":
    unittest.main()
