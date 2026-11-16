from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from decimal import Decimal
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from demo_payment_notifications import FIXTURE, run_demo
from engine.payment_notifications import PaymentNotificationAutomation, validated_balance


class PaymentNotificationTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.db = Path(self.folder.name) / 'automation.db'
        self.automation = PaymentNotificationAutomation(self.db)
        self.fixture = json.loads(FIXTURE.read_text())
        self.now = datetime(2026,11,13,12,tzinfo=UTC)

    def test_all_four_flows_are_dry_run_only_without_network(self):
        with patch('requests.sessions.Session.request', side_effect=AssertionError('Network forbidden')) as network:
            output = run_demo()
        self.assertEqual(output['real_notifications_sent'], 0)
        self.assertEqual([x['preview']['target_role'] for x in output['event_notifications']], ['accounts','sales','accounts'])
        self.assertEqual(output['payment_due']['preview']['target_role'], 'customer')
        self.assertTrue(all(x['preview']['delivery_status']=='dry_run_only' for x in output['event_notifications']))
        network.assert_not_called()

    def test_duplicate_event_survives_restart(self):
        event = self.fixture['events'][0]
        self.assertEqual(self.automation.handle_event(event).status, 'dry_run')
        self.assertEqual(PaymentNotificationAutomation(self.db).handle_event(event).status, 'duplicate_suppressed')

    def test_failure_rolls_back_claim_and_retry_is_safe(self):
        event=self.fixture['events'][0]
        with patch.object(self.automation, '_log', side_effect=RuntimeError('synthetic failure')):
            with self.assertRaises(RuntimeError):
                self.automation.handle_event(event)
        self.assertEqual(self.automation.handle_event(event).status, 'dry_run')
        self.assertEqual(self.automation.handle_event(event).status, 'duplicate_suppressed')

    def test_verified_event_advances_ordering_without_invoice_notification(self):
        verified=deepcopy(self.fixture['events'][0])
        verified['event']='payment.verified'
        verified['data']['status']='VERIFIED'
        verified['event_id']='10000000-0000-4000-8000-000000000088'
        verified['occurred_at']='2026-11-13T12:00:00Z'
        result=self.automation.handle_event(verified)
        self.assertIsNone(result.preview)
        self.assertEqual(result.status,'observed_no_notification')
        self.assertEqual(self.automation.handle_event(self.fixture['events'][0]).status,'stale_suppressed')

    def test_concurrent_duplicate_is_consumed_once(self):
        with ThreadPoolExecutor(max_workers=2) as executor:
            results=list(executor.map(self.automation.handle_event,[self.fixture['events'][0]]*2))
        self.assertEqual(sorted(x.status for x in results), ['dry_run','duplicate_suppressed'])

    def test_conflicting_event_id_fails_closed(self):
        event=self.fixture['events'][0]
        self.automation.handle_event(event)
        changed=deepcopy(event)
        changed['data']['amount']='21000.00'
        with self.assertRaises(ValueError):
            self.automation.handle_event(changed)

    def test_out_of_order_event_is_not_notified(self):
        self.automation.handle_event(self.fixture['events'][1])
        self.assertEqual(self.automation.handle_event(self.fixture['events'][0]).status, 'stale_suppressed')

    def test_equal_timestamp_requires_reconciliation(self):
        self.automation.handle_event(self.fixture['events'][0])
        rejected=deepcopy(self.fixture['events'][1])
        rejected['occurred_at']=self.fixture['events'][0]['occurred_at']
        self.assertEqual(self.automation.handle_event(rejected).status,'reconciliation_required')

    def test_event_deduplication_is_organization_scoped(self):
        event=self.fixture['events'][0]
        self.automation.handle_event(event)
        other=deepcopy(event)
        other['organization_id']='another-synthetic-organization'
        self.assertEqual(self.automation.handle_event(other).status, 'dry_run')

    def test_reminder_uses_remaining_not_reporting_outstanding(self):
        result=self.automation.payment_due(self.fixture['deal'], now=self.now)
        self.assertIn('40000.00',result.preview.body)
        self.assertNotIn('60000.00',result.preview.body)
        self.assertEqual(validated_balance(self.fixture['deal']['balance'])['remaining_to_collect'],Decimal('40000.00'))

    def test_pending_only_balance_does_not_remind_customer(self):
        deal=deepcopy(self.fixture['deal'])
        deal['balance']['pending_verification']='60000.00'
        deal['balance']['remaining_to_collect']='0.00'
        self.assertEqual(self.automation.payment_due(deal,now=self.now).status,'nothing_to_collect')

    def test_cooldown_persists_and_next_reminder_has_new_key(self):
        first=self.automation.payment_due(self.fixture['deal'],now=self.now)
        restarted=PaymentNotificationAutomation(self.db)
        self.assertEqual(restarted.payment_due(self.fixture['deal'],now=self.now).status,'timing_or_cooldown_suppressed')
        later=restarted.payment_due(self.fixture['deal'],now=self.now+timedelta(days=8))
        self.assertEqual(later.status,'dry_run')
        self.assertNotEqual(first.preview.idempotency_key,later.preview.idempotency_key)

    def test_money_rejects_floats_nonfinite_precision_negative_and_inconsistency(self):
        for value in (40000.0, 'NaN','Infinity','-1.00','1.001','99999.00'):
            balance=deepcopy(self.fixture['deal']['balance'])
            balance['remaining_to_collect']=value
            with self.subTest(value=value), self.assertRaises(ValueError):
                validated_balance(balance)

    def test_missing_due_date_is_not_invented(self):
        del self.fixture['deal']['payment_due_date']
        with self.assertRaises(ValueError):
            self.automation.payment_due(self.fixture['deal'],now=self.now)

    def test_rejected_reason_and_event_status_are_validated(self):
        rejected=deepcopy(self.fixture['events'][1])
        del rejected['data']['rejection_reason']
        with self.assertRaises(ValueError):
            self.automation.handle_event(rejected)
        rejected['data']['status']='APPROVED'
        with self.assertRaises(ValueError):
            self.automation.handle_event(rejected)

    def test_real_delivery_is_refused(self):
        with self.assertRaises(ValueError):
            self.automation.handle_event(self.fixture['events'][0],dry_run=False)
        with self.assertRaises(ValueError):
            self.automation.payment_due(self.fixture['deal'],now=self.now,dry_run=False)

    def test_ledger_does_not_store_customer_or_balance_payloads(self):
        self.automation.handle_event(self.fixture['events'][0])
        with closing(sqlite3.connect(self.db)) as conn:
            rows=conn.execute('SELECT * FROM automation_payment_events').fetchall()
            rows+=conn.execute('SELECT * FROM automation_payment_intent_log').fetchall()
        serialized=repr(rows)
        for private in ('Synthetic Travel Customer','sales@example.test','100000.00','SYNTHETIC-UTR'):
            self.assertNotIn(private,serialized)


if __name__ == '__main__':
    unittest.main()
