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

    def test_posts_all_customer_fields_and_marks_sent_after_http_200(self):
        response = Mock(status_code=200, text='{"status":"sent"}')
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
            },
            timeout=10,
        )

    def test_non_200_response_does_not_mark_customer_sent(self):
        response = Mock(status_code=500, text="Gmail send failed")
        with patch.object(outbound_campaign.requests, "post", return_value=response):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 0, 1))
        self.assertIn("HTTP 500: Gmail send failed", result.errors[0])
        self.assertEqual(self.status(), "Pending")

    def test_webhook_timeout_does_not_mark_customer_sent(self):
        with patch.object(
            outbound_campaign.requests,
            "post",
            side_effect=outbound_campaign.requests.Timeout("request timed out"),
        ):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 0, 1))
        self.assertIn("request timed out", result.errors[0])
        self.assertEqual(self.status(), "Pending")

    def test_missing_webhook_configuration_fails_before_sending(self):
        with (
            patch.object(outbound_campaign.requests, "post") as post,
        ):
            with self.assertRaises(CampaignConfigurationError):
                outbound_campaign.trigger_outbound_campaign(webhook_url=None)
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