import tempfile
import unittest
from datetime import UTC, datetime, timedelta

from engine.trigger_action_framework import (
    ActionPreview,
    AutomationEvent,
    RetryPolicy,
    TriggerActionRuntime,
    WorkflowRule,
)


class TriggerActionFrameworkTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.runtime = TriggerActionRuntime(f"{self.temp_dir.name}/runtime.db")
        self.calls = []
        self.runtime.register_action("notify", self.notify)
        self.runtime.register_rule(
            WorkflowRule(
                name="overdue-reminder",
                trigger_kind="schedule",
                trigger_name="daily-receivables",
                action_name="notify",
                conditions={"status": "overdue"},
                cooldown_seconds=3600,
                retry_policy=RetryPolicy(max_attempts=2, retry_delay_seconds=60),
            )
        )
        self.now = datetime(2026, 11, 12, 9, 0, tzinfo=UTC)

    def tearDown(self):
        self.temp_dir.cleanup()

    def notify(self, event, key):
        self.calls.append((event.event_id, key))
        return ActionPreview("notify", key, "accounts")

    def event(self, event_id="evt-1", now=None):
        return AutomationEvent(
            event_id=event_id,
            trigger_kind="schedule",
            trigger_name="daily-receivables",
            payload={"invoice_id": "invoice-1", "status": "overdue"},
            occurred_at=now or self.now,
        )

    def test_dry_run_records_preview_without_calling_action(self):
        result = self.runtime.dispatch(self.event(), dry_run=True)

        self.assertEqual(result[0].status, "dry_run")
        self.assertEqual(result[0].action_preview.target, "dry_run")
        self.assertEqual(self.calls, [])
        self.assertEqual(self.runtime.execution_log()[0][3], "dry_run")

    def test_duplicate_and_cooldown_are_suppressed(self):
        first = self.runtime.dispatch(self.event(), dry_run=False)
        duplicate = self.runtime.dispatch(self.event(), dry_run=False)
        during_cooldown = self.runtime.dispatch(self.event("evt-2"), dry_run=False)

        self.assertEqual(first[0].status, "succeeded")
        self.assertEqual(duplicate[0].status, "duplicate_suppressed")
        self.assertEqual(during_cooldown[0].status, "cooldown_suppressed")
        self.assertEqual(len(self.calls), 1)

    def test_scheduled_events_run_after_cooldown(self):
        self.runtime.dispatch(self.event(), dry_run=False)
        later = self.event("evt-later", self.now + timedelta(hours=2))

        result = self.runtime.run_scheduled("daily-receivables", [later], dry_run=False)

        self.assertEqual(result[0].status, "succeeded")
        self.assertEqual(len(self.calls), 2)

    def test_failure_is_scheduled_for_safe_retry(self):
        attempts = []

        def failing_action(_event, _key):
            attempts.append(1)
            raise RuntimeError("unavailable")

        runtime = TriggerActionRuntime(f"{self.temp_dir.name}/retry.db")
        runtime.register_action("failing", failing_action)
        runtime.register_rule(
            WorkflowRule(
                "retry-workflow",
                "event",
                "payment.submitted",
                "failing",
                retry_policy=RetryPolicy(max_attempts=2, retry_delay_seconds=60),
            )
        )
        event = AutomationEvent("evt-retry", "event", "payment.submitted", {}, self.now)

        first = runtime.dispatch(event, dry_run=False)
        too_early = runtime.dispatch(event, dry_run=False)
        retry = runtime.dispatch(
            AutomationEvent("evt-retry", "event", "payment.submitted", {}, self.now + timedelta(minutes=2)),
            dry_run=False,
        )

        self.assertEqual(first[0].status, "retry_scheduled")
        self.assertEqual(too_early[0].status, "retry_scheduled")
        self.assertEqual(retry[0].status, "retry_exhausted")
        self.assertEqual(len(attempts), 2)

    def test_processing_lease_prevents_a_concurrent_duplicate_action(self):
        nested_results = []

        def reentrant_action(event, key):
            nested_results.extend(runtime.dispatch(event, dry_run=False))
            return ActionPreview("reentrant", key, "accounts")

        runtime = TriggerActionRuntime(f"{self.temp_dir.name}/lease.db")
        runtime.register_action("reentrant", reentrant_action)
        runtime.register_rule(
            WorkflowRule(
                "lease-workflow",
                "event",
                "payment.submitted",
                "reentrant",
                retry_policy=RetryPolicy(processing_lease_seconds=300),
            )
        )
        event = AutomationEvent("evt-lease", "event", "payment.submitted", {}, self.now)

        first = runtime.dispatch(event, dry_run=False)

        self.assertEqual(first[0].status, "succeeded")
        self.assertEqual(nested_results[0].status, "processing")


if __name__ == "__main__":
    unittest.main()
