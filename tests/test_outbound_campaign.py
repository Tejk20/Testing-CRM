import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import Mock, patch

import outbound_campaign
from outbound_campaign import CampaignConfigurationError


class OutboundCampaignTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.temp_dir.name) / "crm_database.db")
        self.db_path_patch = patch.object(outbound_campaign, "DB_PATH", self.db_path)
        self.db_path_patch.start()
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.execute("""
                CREATE TABLE existing_customers (
                    customer_id INTEGER PRIMARY KEY,
                    name TEXT,
                    email TEXT,
                    preferred_destination TEXT,
                    last_booking_date TEXT,
                    loyalty_tier TEXT,
                    interests TEXT,
                    email_sent_status TEXT
                )
            """)
            conn.execute("""
                INSERT INTO existing_customers VALUES
                (1, 'Ada', 'ada@example.test', 'Rome', '2026-01-02',
                 'Gold', 'History', 'Pending')
            """)

    def tearDown(self):
        self.db_path_patch.stop()
        self.temp_dir.cleanup()

    def status(self):
        with closing(sqlite3.connect(self.db_path)) as conn:
            return conn.execute(
                "SELECT email_sent_status FROM existing_customers WHERE customer_id = 1"
            ).fetchone()[0]

    def confirmed_response(self):
        response = Mock(status_code=200, text="")
        response.json.return_value = {
            "status": "sent",
            "idempotency_key": "outbound-customer-1",
            "delivery_id": "make-run-123",
        }
        return response

    def test_posts_customer_context_and_marks_sent_after_matching_ack(self):
        response = self.confirmed_response()
        with patch.object(outbound_campaign.requests, "post", return_value=response) as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 1, 0))
        self.assertEqual(self.status(), "Sent")
        post.assert_called_once_with(
            "https://make.example.test/webhook",
            json={
                "name": "Ada",
                "email": "ada@example.test",
                "preferred_destination": "Rome",
                "last_booking_date": "2026-01-02",
                "loyalty_tier": "Gold",
                "interests": "History",
                "automation": {
                    "event": "outbound_campaign.requested",
                    "template_key": "travel_reengagement_v1",
                    "idempotency_key": "outbound-customer-1",
                    "llm_context": {
                        "system_instructions": outbound_campaign.build_llm_context(
                            "travel_reengagement_v1",
                            {
                                "name": "Ada",
                                "email": "ada@example.test",
                                "preferred_destination": "Rome",
                                "last_booking_date": "2026-01-02",
                                "loyalty_tier": "Gold",
                                "interests": "History",
                            },
                        )["system_instructions"],
                        "template_instructions": "Write a warm re-engagement email with one relevant travel idea based on the customer's stated interests or preferred destination. Invite them to reply for help planning; do not imply a booking already exists.",
                        "customer_context": {
                            "name": "Ada",
                            "email": "ada@example.test",
                            "preferred_destination": "Rome",
                            "last_booking_date": "2026-01-02",
                            "loyalty_tier": "Gold",
                            "interests": "History",
                        },
                        "output_format": {"subject": "string", "body": "string"},
                    },
                },
            },
            timeout=10,
        )

    def test_non_200_response_does_not_mark_customer_sent(self):
        response = Mock(status_code=500, text="Gmail send failed")
        with (
            patch.object(outbound_campaign.requests, "post", return_value=response) as post,
            patch.object(outbound_campaign.time, "sleep"),
        ):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 0, 1))
        self.assertIn("HTTP 500", result.errors[0])
        self.assertIn("not confirmed", result.errors[0])
        self.assertEqual(post.call_count, outbound_campaign.MAX_WEBHOOK_ATTEMPTS)
        self.assertEqual(self.status(), "Pending")

    def test_http_200_without_matching_delivery_ack_keeps_customer_pending(self):
        response = Mock(status_code=200, text="OK")
        response.json.return_value = {
            "status": "sent",
            "idempotency_key": "different-customer",
        }
        with patch.object(outbound_campaign.requests, "post", return_value=response):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 0, 1))
        self.assertEqual(self.status(), "Pending")

    def test_transient_timeout_retries_with_stable_idempotency_key(self):
        response = self.confirmed_response()
        with (
            patch.object(
                outbound_campaign.requests,
                "post",
                side_effect=[outbound_campaign.requests.Timeout(), response],
            ) as post,
            patch.object(outbound_campaign.time, "sleep"),
        ):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 1, 0))
        self.assertEqual(post.call_count, 2)
        self.assertEqual(
            post.call_args_list[0].kwargs["json"]["automation"]["idempotency_key"],
            post.call_args_list[1].kwargs["json"]["automation"]["idempotency_key"],
        )
        self.assertEqual(self.status(), "Sent")

    def test_webhook_timeout_does_not_mark_customer_sent(self):
        with patch.object(
            outbound_campaign.requests,
            "post",
            side_effect=outbound_campaign.requests.Timeout("request timed out"),
        ) as post, patch.object(outbound_campaign.time, "sleep"):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 0, 1))
        self.assertIn("after 3 attempts (Timeout)", result.errors[0])
        self.assertEqual(post.call_count, outbound_campaign.MAX_WEBHOOK_ATTEMPTS)
        self.assertEqual(self.status(), "Pending")

    def test_missing_webhook_configuration_fails_before_sending(self):
        with (
            patch.object(outbound_campaign.requests, "post") as post,
        ):
            with self.assertRaises(CampaignConfigurationError):
                outbound_campaign.trigger_outbound_campaign(webhook_url=None)
        post.assert_not_called()
        self.assertEqual(self.status(), "Pending")

    def test_unknown_template_fails_before_sending(self):
        with patch.object(outbound_campaign.requests, "post") as post:
            with self.assertRaises(CampaignConfigurationError):
                outbound_campaign.trigger_outbound_campaign(
                    webhook_url="https://make.example.test/webhook",
                    template_key="unknown_template",
                )
        post.assert_not_called()
        self.assertEqual(self.status(), "Pending")

    def test_import_adds_pending_customer_and_skips_duplicate(self):
        record = {
            "name": "Grace",
            "email": "grace@example.test",
            "preferred_destination": "Oslo",
            "last_booking_date": "2026-03-01",
            "loyalty_tier": "Silver",
            "interests": "Museums",
        }
        with patch.object(outbound_campaign, "DB_PATH", self.db_path):
            self.assertEqual(outbound_campaign.import_customers([record]), (1, 0))
            self.assertEqual(outbound_campaign.import_customers([record]), (0, 1))
        with closing(sqlite3.connect(self.db_path)) as conn:
            imported_status = conn.execute(
                "SELECT email_sent_status FROM existing_customers WHERE email = ?",
                ("grace@example.test",),
            ).fetchone()[0]
        self.assertEqual(imported_status, "Pending")


if __name__ == "__main__":
    unittest.main()