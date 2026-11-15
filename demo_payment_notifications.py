"""Four Sarvesh-contract mock flows. No network clients, credentials, or sending."""
from copy import deepcopy
from dataclasses import asdict
from datetime import UTC, datetime
import json
from pathlib import Path
import tempfile

from engine.payment_notifications import PaymentNotificationAutomation


FIXTURE = Path(__file__).parent / 'tests' / 'fixtures' / 'payment_notifications_v1.json'


def run_demo():
    fixture = json.loads(FIXTURE.read_text(encoding='utf-8'))
    with tempfile.TemporaryDirectory() as folder:
        db = Path(folder) / 'automation.db'
        automation = PaymentNotificationAutomation(db)
        events = [asdict(automation.handle_event(event)) for event in fixture['events']]
        now = datetime(2026, 11, 13, 12, tzinfo=UTC)
        due = asdict(automation.payment_due(fixture['deal'], now=now))
        cooldown = asdict(automation.payment_due(fixture['deal'], now=now))
        restarted = PaymentNotificationAutomation(db)
        duplicate = asdict(restarted.handle_event(fixture['events'][0]))
        older = deepcopy(fixture['events'][0])
        older['event_id'] = '10000000-0000-4000-8000-000000000099'
        stale = asdict(restarted.handle_event(older))
        return {'mode':'local_mock_dry_run_only', 'event_notifications':events,
                'payment_due':due, 'duplicate_after_restart':duplicate,
                'older_event':stale, 'repeat_reminder':cooldown,
                'real_notifications_sent':0, 'backend_mutations':0}


if __name__ == '__main__':
    print(json.dumps(run_demo(), indent=2))
