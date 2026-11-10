import unittest

from engine.workflow_automation import (
    WorkflowDefinition,
    WorkflowEngine,
    WorkflowEvent,
)


class WorkflowAutomationTests(unittest.TestCase):
    def test_dispatch_runs_matching_enabled_workflow_and_filter(self):
        received = []
        engine = WorkflowEngine()
        engine.register_action("notify_accounts", lambda event: received.append(event.event_id))
        engine.register_workflow(
            WorkflowDefinition(
                name="payment-review",
                trigger="booking.payment_submitted",
                action="notify_accounts",
                filters={"payment_mode": "UPI"},
            )
        )

        result = engine.dispatch(
            WorkflowEvent(
                event_type="booking.payment_submitted",
                event_id="evt-123",
                payload={"payment_mode": "UPI", "amount": 2500},
            )
        )

        self.assertEqual(received, ["evt-123"])
        self.assertEqual(len(result), 1)
        self.assertTrue(result[0].succeeded)

    def test_dispatch_ignores_nonmatching_and_disabled_workflows(self):
        called = []
        engine = WorkflowEngine()
        engine.register_action("action", lambda event: called.append(event.event_id))
        engine.register_workflow(
            WorkflowDefinition("wrong-mode", "payment.submitted", "action", {"mode": "Cash"})
        )
        engine.register_workflow(
            WorkflowDefinition("disabled", "payment.submitted", "action", enabled=False)
        )

        result = engine.dispatch(
            WorkflowEvent("payment.submitted", "evt-1", {"mode": "UPI"})
        )

        self.assertEqual(called, [])
        self.assertEqual(result, ())

    def test_action_error_is_reported_without_exposing_exception_text(self):
        engine = WorkflowEngine()

        def fail(event):
            raise RuntimeError("sensitive action detail")

        engine.register_action("failing", fail)
        engine.register_workflow(WorkflowDefinition("fails", "test.event", "failing"))
        result = engine.dispatch(WorkflowEvent("test.event", "evt-2", {}))

        self.assertFalse(result[0].succeeded)
        self.assertEqual(result[0].error, "Action failed (RuntimeError).")
        self.assertNotIn("sensitive action detail", result[0].error)

    def test_registration_rejects_unknown_actions(self):
        engine = WorkflowEngine()
        with self.assertRaises(ValueError):
            engine.register_workflow(WorkflowDefinition("bad", "x", "missing"))


if __name__ == "__main__":
    unittest.main()