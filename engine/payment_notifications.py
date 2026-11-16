"""Sarvesh v1 contract adapter: local dry-run notifications, never payment writes.

Backend balances remain authoritative. SQLite stores execution/deduplication
metadata only; customer/payment records and message contents are not persisted.
"""
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
import hashlib
import json
import re
import sqlite3

from engine.payment_reminders import ReminderPolicy, plan_payment_reminders
from engine.sales_to_accounts_workflows import build_sales_to_accounts_engine
from engine.workflow_automation import WorkflowEvent


def required(data, field):
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f'{field} is required')
    return value.strip()


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError('Timestamp must be an ISO string')
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError('Timestamp must be timezone-aware')
    return parsed.astimezone(UTC)


def validated_balance(balance):
    """Validate Decimal identities; never derive balances from raw payments."""
    if not isinstance(balance, dict):
        raise ValueError('Backend balance snapshot is required')
    result = {}
    for field in ('total_value', 'verified_received', 'pending_verification',
                  'outstanding', 'remaining_to_collect'):
        value = balance.get(field)
        if not isinstance(value, str) or not re.fullmatch(r'[0-9]{1,14}\.[0-9]{2}', value):
            raise ValueError(f'{field} must be a non-negative two-decimal string')
        result[field] = Decimal(value)
    if (result['total_value'] <= 0
            or result['outstanding'] != result['total_value'] - result['verified_received']
            or result['remaining_to_collect'] != result['outstanding'] - result['pending_verification']):
        raise ValueError('Inconsistent backend balance snapshot')
    return result


@dataclass(frozen=True)
class NotificationPreview:
    flow: str
    target_role: str
    subject: str
    body: str
    idempotency_key: str
    delivery_status: str = 'dry_run_only'


@dataclass(frozen=True)
class NotificationResult:
    status: str
    preview: NotificationPreview | None = None


class PaymentNotificationAutomation:
    """Atomic event consumption + ordering guard. No network delivery adapter."""
    def __init__(self, db_path):
        self.db_path = str(db_path)
        self.engine = build_sales_to_accounts_engine()
        with closing(sqlite3.connect(self.db_path)) as conn:
            conn.executescript('''
                CREATE TABLE IF NOT EXISTS automation_payment_events (
                    organization_id TEXT NOT NULL, event_id TEXT NOT NULL,
                    fingerprint TEXT NOT NULL, decision TEXT NOT NULL,
                    PRIMARY KEY(organization_id,event_id));
                CREATE TABLE IF NOT EXISTS automation_payment_watermarks (
                    organization_id TEXT NOT NULL, payment_id TEXT NOT NULL,
                    occurred_at TEXT NOT NULL, event_id TEXT NOT NULL,
                    PRIMARY KEY(organization_id,payment_id));
                CREATE TABLE IF NOT EXISTS automation_deal_reminders (
                    organization_id TEXT NOT NULL, deal_id TEXT NOT NULL,
                    count INTEGER NOT NULL, last_at TEXT NOT NULL,
                    PRIMARY KEY(organization_id,deal_id));
                CREATE TABLE IF NOT EXISTS automation_payment_intent_log (
                    idempotency_key TEXT PRIMARY KEY, flow TEXT NOT NULL,
                    target_role TEXT NOT NULL, delivery_status TEXT NOT NULL);
            ''')

    def _log(self, conn, preview):
        conn.execute('INSERT INTO automation_payment_intent_log VALUES (?,?,?,?)',
                     (preview.idempotency_key, preview.flow, preview.target_role, preview.delivery_status))

    def handle_event(self, event, *, dry_run=True):
        if dry_run is not True:
            raise ValueError('Real payment notifications are not implemented or authorized')
        org, event_id = required(event, 'organization_id'), required(event, 'event_id')
        event_type = required(event, 'event')
        when = timestamp(required(event, 'occurred_at'))
        data = event.get('data')
        if not isinstance(data, dict):
            raise ValueError('data must be an object')
        payment_id, deal_id = required(data, 'payment_id'), required(data, 'deal_id')
        required(data, 'customer_id')
        expected = {'payment.submitted':'PENDING_ACCOUNTS_VERIFICATION',
                    'payment.verified':'VERIFIED', 'payment.rejected':'REJECTED',
                    'payment.approved':'APPROVED'}
        if event_type not in expected or data.get('status') != expected[event_type]:
            raise ValueError('Event/status mismatch')
        balance = validated_balance(data.get('balance'))
        if event_type == 'payment.rejected':
            required(data, 'rejection_reason')
        fingerprint = hashlib.sha256(json.dumps(event, sort_keys=True, allow_nan=False,
                                                 separators=(',', ':')).encode()).hexdigest()
        preview = None
        if event_type != 'payment.verified':
            executions = self.engine.dispatch(WorkflowEvent(event_type, event_id, data))
            if len(executions) != 1 or not executions[0].succeeded:
                raise ValueError('Existing intent mapping rejected the event')
            intent = executions[0].result
            subjects = {'payment.submitted':'Accounts verification requested',
                        'payment.rejected':'Sales payment correction required',
                        'payment.approved':'Accounts: payment ready for invoice preparation'}
            body = f"Payment {payment_id}; deal {deal_id}. Backend status: {data['status']}. "
            if event_type == 'payment.rejected':
                body += 'Reason: ' + data['rejection_reason'] + '. '
            elif event_type == 'payment.approved':
                body += 'Prepare for Accounts review; no invoice has been created. '
            else:
                body += 'Human Accounts verification is required; this is not verified revenue. '
            body += f"Remaining to collect: {balance['remaining_to_collect']:.2f}."
            preview = NotificationPreview(event_type, intent.recipient_role, subjects[event_type],
                                          body, f'{org}:{intent.idempotency_key}')
        with closing(sqlite3.connect(self.db_path)) as conn:
            conn.execute('BEGIN IMMEDIATE')
            existing = conn.execute('SELECT fingerprint FROM automation_payment_events WHERE organization_id=? AND event_id=?', (org,event_id)).fetchone()
            if existing:
                if existing[0] != fingerprint:
                    raise ValueError('Conflicting payload for an existing event_id')
                return NotificationResult('duplicate_suppressed')
            watermark = conn.execute('SELECT occurred_at FROM automation_payment_watermarks WHERE organization_id=? AND payment_id=?', (org,payment_id)).fetchone()
            decision = 'dry_run' if preview else 'observed_no_notification'
            if watermark and when <= timestamp(watermark[0]):
                decision = 'stale_suppressed' if when < timestamp(watermark[0]) else 'reconciliation_required'
                preview = None
            else:
                conn.execute('INSERT OR REPLACE INTO automation_payment_watermarks VALUES (?,?,?,?)',
                             (org,payment_id,when.isoformat(),event_id))
            conn.execute('INSERT INTO automation_payment_events VALUES (?,?,?,?)',
                         (org,event_id,fingerprint,decision))
            if preview:
                self._log(conn, preview)
            conn.commit()
        return NotificationResult(decision, preview)

    def payment_due(self, deal, *, now, policy=ReminderPolicy(), dry_run=True):
        if dry_run is not True:
            raise ValueError('Only local dry-run delivery is available')
        if now.tzinfo is None or now.utcoffset() is None:
            raise ValueError('now must be timezone-aware')
        now = now.astimezone(UTC)
        org, deal_id = required(deal, 'organization_id'), required(deal, 'id')
        required(deal, 'customer')
        balance = validated_balance(deal.get('balance'))
        if balance['remaining_to_collect'] == 0:
            return NotificationResult('nothing_to_collect')
        # Missing due dates fail closed: never substitute deal_date or invent one.
        due = required(deal, 'payment_due_date')
        due_at = timestamp(due + 'T00:00:00+00:00')
        with closing(sqlite3.connect(self.db_path)) as conn:
            conn.execute('BEGIN IMMEDIATE')
            row = conn.execute('SELECT count,last_at FROM automation_deal_reminders WHERE organization_id=? AND deal_id=?', (org,deal_id)).fetchone()
            count, last = (row[0],timestamp(row[1])) if row else (0,None)
            plan = plan_payment_reminders(invoice_id=deal_id, payment_status='due',
                due_at=due_at, now=now, customer_reminders_sent=count,
                last_customer_reminder_at=last, accounts_escalations_sent=0,
                last_accounts_escalation_at=None, policy=policy)
            if not plan or not plan.customer_template_key:
                return NotificationResult('timing_or_cooldown_suppressed')
            preview = NotificationPreview('payment.due', 'customer', 'Payment reminder',
                f"Deal {deal_id}: remaining to collect {balance['remaining_to_collect']:.2f}; due {due}. Pending verification is excluded.",
                f'{org}:deal-reminder:{deal_id}:{count+1}')
            self._log(conn, preview)
            conn.execute('INSERT OR REPLACE INTO automation_deal_reminders VALUES (?,?,?,?)',
                         (org,deal_id,count+1,now.isoformat()))
            conn.commit()
        return NotificationResult('dry_run', preview)
