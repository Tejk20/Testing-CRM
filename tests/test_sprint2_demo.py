import unittest

from demo_sprint2 import run_demo


class Sprint2DemoTests(unittest.TestCase):
    def test_local_demo_covers_campaign_receivables_and_workflow_intents(self):
        result = run_demo()

        self.assertEqual(result["mode"], "local_mock_only")
        self.assertFalse(result["campaign"]["used_fallback"])
        self.assertEqual(
            [item["action"] for item in result["payment_workflow_intents"]],
            ["notify_accounts", "notify_sales", "request_invoice_preparation"],
        )
        self.assertIn(
            "accounts_payment_escalation",
            [item["intent_type"] for item in result["receivables_intents"]],
        )
        self.assertEqual(result["scheduled_trigger"][0]["status"], "dry_run")


if __name__ == "__main__":
    unittest.main()
