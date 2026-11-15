import sqlite3
import os
import tempfile
import unittest
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import Mock, patch

import outbound_campaign
from engine.automation_ledger import PROCESSING_LEASE
from outbound_campaign import CampaignConfigurationError


class OutboundCampaignTests(unittest.TestCase):
    def setUp(self):
        self.auth_env = patch.dict(os.environ, {"MAKE_OUTBOUND_WEBHOOK_API_KEY": "synthetic-test-key"})
        self.auth_env.start()
        self.addCleanup(self.auth_env.stop)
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

    def operation(self):
        with closing(sqlite3.connect(self.db_path)) as conn:
            return conn.execute(
                """
                SELECT operation_key, template_key, state, attempt_count, delivery_id,
                       last_error_code
                FROM automation_operations
                WHERE operation_key = 'outbound-customer-1'
                """
            ).fetchone()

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
            headers={"x-make-apikey": "synthetic-test-key"},
            allow_redirects=False,
        )

    def test_missing_auth_fails_before_http_or_ledger_creation(self):
        with patch.dict(os.environ, {}, clear=True), patch.object(outbound_campaign.requests, "post") as post:
            with self.assertRaises(CampaignConfigurationError):
                outbound_campaign.trigger_outbound_campaign(webhook_url="https://make.example.test/webhook")
        post.assert_not_called()
        self.assertEqual(self.status(), "Pending")
        with closing(sqlite3.connect(self.db_path)) as conn:
            self.assertIsNone(conn.execute("SELECT name FROM sqlite_master WHERE name='automation_operations'").fetchone())

    def test_selected_customer_does_not_send_other_pending_rows(self):
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.execute("INSERT INTO existing_customers (customer_id,name,email,email_sent_status) VALUES (2,'Other','other@example.test','Pending')")
        with patch.object(outbound_campaign.requests,'post',return_value=self.confirmed_response()) as post:
            result=outbound_campaign.trigger_outbound_campaign(webhook_url='https://make.example.test/webhook',customer_ids=[1],max_http_attempts=1)
        self.assertEqual(result.processed,1)
        post.assert_called_once()
        with closing(sqlite3.connect(self.db_path)) as conn:
            self.assertEqual(conn.execute('SELECT email_sent_status FROM existing_customers WHERE customer_id=2').fetchone()[0],'Pending')

    def test_ui_one_attempt_timeout_does_not_retry(self):
        with patch.object(outbound_campaign.requests,'post',side_effect=outbound_campaign.requests.Timeout()) as post:
            result=outbound_campaign.trigger_outbound_campaign(webhook_url='https://make.example.test/webhook',customer_ids=[1],max_http_attempts=1)
        self.assertEqual(post.call_count,1)
        self.assertEqual(result.sent,0)
        self.assertEqual(self.status(),'Pending')

    def test_empty_selection_fails_before_posting(self):
        with patch.object(outbound_campaign.requests,'post') as post:
            with self.assertRaises(CampaignConfigurationError):
                outbound_campaign.trigger_outbound_campaign(webhook_url='https://make.example.test/webhook',customer_ids=[])
        post.assert_not_called()

    def test_explicit_secret_is_header_only_and_is_not_persisted(self):
        secret = "synthetic-explicit-key"
        with patch.object(outbound_campaign.requests, "post", return_value=self.confirmed_response()) as post:
            outbound_campaign.trigger_outbound_campaign(webhook_url="https://make.example.test/webhook", webhook_api_key=secret)
        self.assertEqual(post.call_args.kwargs["headers"], {"x-make-apikey": secret})
        self.assertNotIn(secret, repr(post.call_args.kwargs["json"]))
        with closing(sqlite3.connect(self.db_path)) as conn:
            self.assertNotIn(secret, repr(conn.execute("SELECT * FROM automation_operations").fetchall()))

    def confirmed_recipient(self):
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.execute("UPDATE existing_customers SET email='synthetic@example.edu' WHERE customer_id=1")

    def test_confirmed_selection_sends_profile_once_and_records_real_ack(self):
        self.confirmed_recipient()
        with patch.object(outbound_campaign.requests, 'post', return_value=self.confirmed_response()) as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url='https://make.example.test/webhook', customer_ids=[1],
                max_http_attempts=1, recipient_confirmed=True, request_timeout=120)
            again = outbound_campaign.trigger_outbound_campaign(
                webhook_url='https://make.example.test/webhook', customer_ids=[1],
                max_http_attempts=1, recipient_confirmed=True, request_timeout=120)
        self.assertEqual((result.sent, again.processed, post.call_count), (1, 0, 1))
        self.assertEqual(post.call_args.kwargs['timeout'], 120)
        self.assertEqual(post.call_args.kwargs['json']['automation']['approval_scope'], 'selected_recipient')
        self.assertEqual(post.call_args.kwargs['json']['email'], 'synthetic@example.edu')
        self.assertEqual(self.operation()[4], 'make-run-123')
        self.assertEqual(self.status(), 'Sent')

    def test_confirmed_reserved_test_recipient_is_not_sent(self):
        with patch.object(outbound_campaign.requests, 'post') as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url='https://make.example.test/webhook', customer_ids=[1],
                max_http_attempts=1, recipient_confirmed=True)
        post.assert_not_called()
        self.assertEqual(result.sent, 0)
        self.assertIn('reserved test address', result.errors[0])

    def test_live_template_fallback_is_personalized_and_disclosed(self):
        self.confirmed_recipient()
        response = self.confirmed_response()
        response.json.return_value['content_source'] = 'template_fallback'
        with patch.object(outbound_campaign.requests, 'post', return_value=response) as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url='https://make.example.test/webhook', customer_ids=[1],
                max_http_attempts=1, recipient_confirmed=True)
        body = post.call_args.kwargs['json']['automation']['fallback_email_body']
        for fact in ('Ada', 'Rome', 'Gold', 'History', '2026-01-02'):
            self.assertIn(fact, body)
        self.assertEqual(result.sent, 1)
        self.assertTrue(any('profile-based template' in notice for notice in result.notices))
        self.assertEqual(self.status(), 'Sent')

    def test_confirmed_uncertain_outcomes_are_not_resent(self):
        self.confirmed_recipient()
        for outcome in ('timeout', 'accepted', 'http_500'):
            with self.subTest(outcome=outcome):
                with closing(sqlite3.connect(self.db_path)) as conn, conn:
                    conn.execute('DROP TABLE IF EXISTS automation_operations')
                response = Mock(status_code=500 if outcome == 'http_500' else 200)
                response.json.side_effect = ValueError('No final acknowledgement')
                with patch.object(outbound_campaign.requests, 'post', side_effect=outbound_campaign.requests.Timeout() if outcome == 'timeout' else None, return_value=response) as post:
                    for _ in range(2):
                        result = outbound_campaign.trigger_outbound_campaign(
                            webhook_url='https://make.example.test/webhook', customer_ids=[1],
                            max_http_attempts=1, recipient_confirmed=True)
                        self.assertEqual(result.awaiting_confirmation, 1)
                self.assertEqual(post.call_count, 1)
                self.assertEqual(self.status(), 'Pending')
                self.assertEqual(self.operation()[2], 'provider_accepted')

    def test_confirmed_send_refuses_retry_configuration_before_network(self):
        with patch.object(outbound_campaign.requests, 'post') as post:
            with self.assertRaises(CampaignConfigurationError):
                outbound_campaign.trigger_outbound_campaign(
                    webhook_url='https://make.example.test/webhook',
                    max_http_attempts=3, recipient_confirmed=True)
        post.assert_not_called()

    def test_auth_rejects_insecure_transport_and_header_injection(self):
        for url, secret in (("http://make.example.test/webhook", "synthetic-key"), ("https://make.example.test/webhook", "bad\r\nheader")):
            with self.subTest(url=url), patch.object(outbound_campaign.requests, "post") as post:
                with self.assertRaises(CampaignConfigurationError):
                    outbound_campaign.trigger_outbound_campaign(webhook_url=url, webhook_api_key=secret)
                post.assert_not_called()

    def test_malformed_stored_keys_fail_without_network_or_ledger_changes(self):
        for secret in ("synthetic\x00key", "synthetic\x16key", "synthetic\tkey",
                       "synthetic\x7fkey", "synthetic\u200bkey", "x" * 513,
                       " synthetic-key", "synthetic-key "):
            with self.subTest(secret_case=repr(secret[:12])), patch.object(outbound_campaign.requests, "post") as post:
                with self.assertRaises(CampaignConfigurationError) as error:
                    outbound_campaign.trigger_outbound_campaign(
                        webhook_url="https://make.example.test/webhook", webhook_api_key=secret)
                self.assertNotIn(secret, str(error.exception))
                post.assert_not_called()
                self.assertEqual(self.status(), "Pending")
        with closing(sqlite3.connect(self.db_path)) as conn:
            self.assertIsNone(conn.execute(
                "SELECT name FROM sqlite_master WHERE name = 'automation_operations'"
            ).fetchone())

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

    def test_final_ack_requires_a_delivery_identifier(self):
        response = Mock(status_code=200, text="")
        response.json.return_value = {
            "status": "sent",
            "idempotency_key": "outbound-customer-1",
        }
        with patch.object(outbound_campaign.requests, "post", return_value=response):
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 0, 1))
        self.assertEqual(self.status(), "Pending")
        self.assertEqual(self.operation()[2], "failed")
        self.assertEqual(self.operation()[5], "missing_delivery_id")

    def test_provider_acceptance_is_not_resent_while_waiting_for_confirmation(self):
        accepted = Mock(status_code=200, text="")
        accepted.json.return_value = {
            "status": "accepted",
            "idempotency_key": "outbound-customer-1",
        }
        with patch.object(outbound_campaign.requests, "post", return_value=accepted) as post:
            first = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )
            second = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((first.sent, first.awaiting_confirmation, first.failed), (0, 1, 0))
        self.assertEqual((second.sent, second.awaiting_confirmation, second.failed), (0, 1, 0))
        self.assertIn("final delivery confirmation", first.notices[0])
        self.assertEqual(post.call_count, 1)
        self.assertEqual(self.status(), "Pending")
        self.assertEqual(self.operation()[2], "provider_accepted")

    def test_queued_response_is_not_automatically_resent(self):
        queued = Mock(status_code=200, text="")
        queued.json.return_value = {
            "status": "queued",
            "idempotency_key": "outbound-customer-1",
        }
        with patch.object(outbound_campaign.requests, "post", return_value=queued) as post:
            first = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )
            second = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((first.awaiting_confirmation, first.failed), (1, 0))
        self.assertEqual((second.awaiting_confirmation, second.failed), (1, 0))
        self.assertEqual(post.call_count, 1)
        with closing(sqlite3.connect(self.db_path)) as conn:
            state, awaiting_confirmation = conn.execute(
                """
                SELECT state, awaiting_confirmation
                FROM automation_operations
                WHERE operation_key = 'outbound-customer-1'
                """
            ).fetchone()
        self.assertEqual((state, awaiting_confirmation), ("queued", 1))

    def test_confirmed_operation_reconciles_pending_customer_without_posting_again(self):
        with patch.object(
            outbound_campaign.requests,
            "post",
            return_value=self.confirmed_response(),
        ):
            outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.execute(
                "UPDATE existing_customers SET email_sent_status = 'Pending' WHERE customer_id = 1"
            )

        with patch.object(outbound_campaign.requests, "post") as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        post.assert_not_called()
        self.assertEqual((result.processed, result.sent, result.failed), (1, 1, 0))
        self.assertEqual(self.status(), "Sent")

    def test_ledger_does_not_store_customer_payload_or_webhook_url(self):
        with patch.object(
            outbound_campaign.requests,
            "post",
            return_value=self.confirmed_response(),
        ):
            outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        with closing(sqlite3.connect(self.db_path)) as conn:
            operation_columns = [
                row[1] for row in conn.execute("PRAGMA table_info(automation_operations)")
            ]
            event_columns = [
                row[1] for row in conn.execute("PRAGMA table_info(automation_execution_events)")
            ]
            rows = conn.execute("SELECT * FROM automation_operations").fetchall()
            rows += conn.execute("SELECT * FROM automation_execution_events").fetchall()
        serialized_rows = repr(rows)

        self.assertNotIn("email", operation_columns + event_columns)
        self.assertNotIn("webhook", operation_columns + event_columns)
        self.assertNotIn("Ada", serialized_rows)
        self.assertNotIn("ada@example.test", serialized_rows)
        self.assertNotIn("https://make.example.test", serialized_rows)

    def test_existing_ledger_schema_gains_confirmation_flag_without_data_reset(self):
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.execute(
                """
                CREATE TABLE automation_operations (
                    operation_key TEXT PRIMARY KEY,
                    workflow_name TEXT NOT NULL,
                    template_key TEXT NOT NULL,
                    state TEXT NOT NULL,
                    attempt_count INTEGER NOT NULL DEFAULT 0,
                    delivery_id TEXT,
                    last_error_code TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                INSERT INTO automation_operations (
                    operation_key, workflow_name, template_key, state, attempt_count,
                    created_at, updated_at
                ) VALUES ('existing-operation', 'outbound_campaign', 'travel_reengagement_v1',
                          'failed', 1, '2026-11-12T00:00:00+00:00',
                          '2026-11-12T00:00:00+00:00')
                """
            )
            outbound_campaign.ensure_automation_ledger(conn.cursor())

            columns = [row[1] for row in conn.execute("PRAGMA table_info(automation_operations)")]
            migrated_row = conn.execute(
                """
                SELECT operation_key, state, awaiting_confirmation
                FROM automation_operations
                WHERE operation_key = 'existing-operation'
                """
            ).fetchone()

        self.assertIn("awaiting_confirmation", columns)
        self.assertEqual(migrated_row, ("existing-operation", "failed", 0))

    def test_active_operation_is_not_dispatched_twice(self):
        now = datetime.now(UTC).isoformat()
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            cursor = conn.cursor()
            outbound_campaign.ensure_automation_ledger(cursor)
            cursor.execute(
                """
                INSERT INTO automation_operations (
                    operation_key, workflow_name, template_key, state, attempt_count,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "outbound-customer-1",
                    "outbound_campaign",
                    "travel_reengagement_v1",
                    "processing",
                    1,
                    now,
                    now,
                ),
            )

        with patch.object(outbound_campaign.requests, "post") as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        post.assert_not_called()
        self.assertEqual((result.processed, result.sent, result.processing, result.failed), (1, 0, 1, 0))
        self.assertIn("already processing", result.notices[0])

    def test_stale_processing_operation_is_reclaimed_with_the_same_key(self):
        stale = (datetime.now(UTC) - PROCESSING_LEASE - timedelta(seconds=1)).isoformat()
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            cursor = conn.cursor()
            outbound_campaign.ensure_automation_ledger(cursor)
            cursor.execute(
                """
                INSERT INTO automation_operations (
                    operation_key, workflow_name, template_key, state, attempt_count,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "outbound-customer-1",
                    "outbound_campaign",
                    "travel_reengagement_v1",
                    "processing",
                    1,
                    stale,
                    stale,
                ),
            )

        with patch.object(
            outbound_campaign.requests,
            "post",
            return_value=self.confirmed_response(),
        ) as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        post.assert_called_once()
        self.assertEqual((result.processed, result.sent, result.failed), (1, 1, 0))
        self.assertEqual(self.operation()[3], 2)

    def test_failed_operation_reuses_the_persisted_operation_key_on_later_launch(self):
        failed = Mock(status_code=500, text="")
        with (
            patch.object(outbound_campaign.requests, "post", return_value=failed),
            patch.object(outbound_campaign.time, "sleep"),
        ):
            outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )
        self.assertEqual(self.operation()[2], "failed")

        with patch.object(
            outbound_campaign.requests,
            "post",
            return_value=self.confirmed_response(),
        ) as post:
            result = outbound_campaign.trigger_outbound_campaign(
                webhook_url="https://make.example.test/webhook",
            )

        self.assertEqual((result.processed, result.sent, result.failed), (1, 1, 0))
        self.assertEqual(
            post.call_args.kwargs["json"]["automation"]["idempotency_key"],
            self.operation()[0],
        )
        self.assertEqual(self.operation()[3], 2)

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
