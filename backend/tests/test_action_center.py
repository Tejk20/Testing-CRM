"""Real database/auth tests for native task rules; external network is forbidden."""
from datetime import timedelta
import uuid
from unittest.mock import patch
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.tokens import issue_tokens
from apps.core.tenancy import clear_current_org
from apps.integrations.models import AutomationAction, AutomationActionEvent, AutomationActionRun, AutomationNotice
from apps.integrations.automation.action_services import reconcile_organization
from apps.sales.models import FollowUp
from tests.role_workspace_fixtures import seed_synthetic_workspace

BASE = "/api/v1/integrations/automation/action-center/"


class ActionCenterTests(TestCase):
    def setUp(self):
        self.fixture = seed_synthetic_workspace()
        net = patch("socket.socket.connect", side_effect=AssertionError("External network forbidden"))
        self.network = net.start(); self.addCleanup(net.stop); self.addCleanup(clear_current_org)

    def client_for(self, role="ceo"):
        person = self.fixture.people[role]
        client = APIClient(); client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
        return client

    def data(self, response):
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["data"]

    def post(self, path="run/", data=None, role="ceo"):
        return self.client_for(role).post(BASE + path, data or {}, format="json")

    def overview(self, role="ceo"):
        return self.data(self.client_for(role).get(BASE))

    def create(self, role="ceo", **extra):
        return self.post("tasks/", {"title": "Review synthetic Sales contact", "department": "sales",
            "due_at": (timezone.now() + timedelta(hours=2)).isoformat(), "idempotency_key": str(uuid.uuid4()),
            "assigned_to_id": str(self.fixture.people["sales_a"].user.id), **extra}, role)

    def test_rule_creates_one_due_followup_task_and_assignment_notice(self):
        result = self.data(self.post())
        self.assertEqual(result["created"], 1)
        task = AutomationAction.objects.get()
        self.assertEqual(task.source_id, self.fixture.follow_a.id)
        self.assertEqual(task.assigned_to_id, self.fixture.people["sales_a"].user.id)
        self.assertEqual(AutomationNotice.objects.get().kind, "assigned")

    def test_repeated_sweeps_do_not_duplicate_tasks_events_or_notices(self):
        for _ in range(3): self.data(self.post())
        self.assertEqual(AutomationAction.objects.count(), 1)
        self.assertEqual(AutomationActionEvent.objects.count(), 1)
        self.assertEqual(AutomationNotice.objects.count(), 1)

    def test_overdue_task_escalates_once_to_ceo(self):
        source = self.fixture.follow_a; source.due_at = timezone.now() - timedelta(hours=25); source.save()
        self.data(self.post()); self.data(self.post())
        self.assertEqual(AutomationNotice.objects.filter(kind="escalated").count(), 1)
        self.assertTrue(self.overview()["items"][0]["escalated"])
        self.assertEqual(self.overview()["counts"]["escalated"], 1)

    def test_source_completion_closes_task_without_changing_source(self):
        self.data(self.post())
        source = self.fixture.follow_a; source.status = FollowUp.Status.COMPLETED; source.save()
        self.data(self.post())
        task = AutomationAction.objects.get(); self.assertEqual(task.state, "closed")
        self.assertEqual(task.close_reason, "source_completed")
        self.assertEqual(self.overview()["counts"]["open"], 0)
        self.assertEqual(FollowUp.all_objects.get(pk=source.pk).status, "completed")

    def test_committed_source_change_triggers_rule_without_dashboard_request(self):
        with self.captureOnCommitCallbacks(execute=True):
            self.fixture.follow_a.save()
        self.assertEqual(AutomationAction.objects.count(), 1)

    def test_existing_sales_completion_api_closes_projected_task_after_commit(self):
        self.data(self.post())
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client_for("sales_a").post(f"/api/v1/followups/{self.fixture.follow_a.id}/complete/", {}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(AutomationAction.objects.get().state, "closed")

    def test_automated_source_cannot_be_closed_or_reassigned_through_task_api(self):
        self.data(self.post()); task = AutomationAction.objects.get()
        self.assertEqual(self.post(f"tasks/{task.id}/", {"operation": "complete", "version": task.version}).status_code, 400)
        self.assertEqual(FollowUp.all_objects.get(pk=task.source_id).status, "pending")

    def test_scheduled_command_works_without_external_services(self):
        from django.core.management import call_command
        from io import StringIO
        output = StringIO(); call_command("run_automation_actions", stdout=output)
        self.assertIn("deferred=0", output.getvalue())
        self.assertEqual(AutomationAction.objects.count(), 2)
        self.network.assert_not_called()

    def test_rolled_back_source_change_does_not_run_rule(self):
        from django.db import transaction
        with self.captureOnCommitCallbacks(execute=True):
            try:
                with transaction.atomic():
                    self.fixture.follow_a.save()
                    raise ValueError("Synthetic rollback")
            except ValueError: pass
        self.assertFalse(AutomationAction.objects.exists())

    def test_source_reopen_reuses_task_and_starts_new_notification_cycle(self):
        self.data(self.post()); task = AutomationAction.objects.get()
        source = self.fixture.follow_a; source.status = "completed"; source.save(); self.data(self.post())
        source.status = "pending"; source.save(); self.data(self.post())
        task.refresh_from_db(); self.assertEqual(task.cycle, 2); self.assertEqual(task.state, "open")
        self.assertEqual(AutomationAction.objects.count(), 1)
        self.assertEqual(AutomationNotice.objects.filter(kind="assigned").count(), 2)

    def test_sales_can_only_see_own_assigned_tasks(self):
        self.data(self.post())
        self.assertEqual(self.overview("sales_a")["counts"]["open"], 1)
        self.assertEqual(self.overview("sales_b")["counts"]["open"], 0)
        self.assertEqual(self.overview("accounts")["counts"]["open"], 0)
        self.assertEqual(self.overview("other_ceo")["counts"]["open"], 0)

    def test_workspace_lists_only_tasks_assigned_to_the_signed_in_employee(self):
        task = self.data(self.create())
        personal = self.data(self.client_for("sales_a").get(BASE + "mine/"))
        self.assertFalse(personal["can_manage"])
        self.assertEqual([row["id"] for row in personal["items"]], [task["id"]])
        self.assertEqual(personal["employees"], [])
        self.assertEqual(self.data(self.client_for("sales_b").get(BASE + "mine/"))["items"], [])
        self.assertEqual(self.data(self.client_for("other_ceo").get(BASE + "mine/"))["items"], [])
        self.assertEqual(self.data(self.client_for("ceo").get(BASE + "mine/"))["items"], [])
        self.assertIn(task["id"], [row["id"] for row in self.overview()["items"]])
        self.data(self.post("tasks/" + task["id"] + "/", {"operation": "complete", "version": task["version"]}, role="sales_a"))
        self.assertEqual(self.data(self.client_for("sales_a").get(BASE + "mine/"))["counts"]["open"], 0)

    def test_manager_can_delete_manual_customer_task_and_employee_loses_access(self):
        task = self.data(self.create(department="customers"))
        self.assertEqual(task["section_label"], "Customers")
        path = f"tasks/{task['id']}/"
        data = {"operation": "delete", "version": task["version"]}
        self.assertEqual(self.post(path, data, role="sales_a").status_code, 403)
        self.assertEqual(self.post(path, data, role="other_ceo").status_code, 404)
        self.assertEqual(self.data(self.post(path, data))["state"], "deleted")
        self.assertEqual(self.data(self.client_for("sales_a").get(BASE + "mine/"))["items"], [])
        self.assertEqual(self.overview()["items"], [])
        self.assertTrue(AutomationActionEvent.objects.filter(task_id=task["id"], code="deleted").exists())

    def test_delete_leaves_automated_followup_untouched(self):
        self.data(self.post())
        task = AutomationAction.objects.get()
        response = self.post(f"tasks/{task.id}/", {"operation": "delete", "version": task.version})
        self.assertEqual(response.status_code, 400)
        task.refresh_from_db()
        self.assertEqual(task.state, "open")
        self.assertEqual(FollowUp.all_objects.get(pk=task.source_id).status, "pending")

    def test_section_tasks_show_results_to_ceo_and_only_assigned_work_to_employees(self):
        sales = self.data(self.create(department="sales"))
        customer = self.data(self.create(department="customers"))
        unassigned = self.data(self.create(department="customers", assigned_to_id=None))
        ceo = self.data(self.client_for().get(BASE + "sections/customers/"))
        self.assertFalse(ceo["can_manage"])
        self.assertEqual({item["id"] for item in ceo["items"]}, {customer["id"], unassigned["id"]})
        employee = self.client_for("sales_a")
        self.assertEqual([item["id"] for item in self.data(employee.get(BASE + "sections/customers/"))["items"]], [customer["id"]])
        self.assertEqual([item["id"] for item in self.data(employee.get(BASE + "sections/sales/"))["items"]], [sales["id"]])
        for role in ["sales_b", "accounts", "other_ceo"]:
            self.assertEqual(self.data(self.client_for(role).get(BASE + "sections/customers/"))["items"], [])
        self.assertEqual(self.client_for().get(BASE + "sections/invalid/").status_code, 404)

    def test_anonymous_and_revoked_member_are_rejected(self):
        self.assertEqual(APIClient().get(BASE).status_code, 401)
        client = self.client_for("ceo"); member = self.fixture.people["ceo"].membership
        member.is_active = False; member.save()
        self.assertEqual(client.get(BASE).status_code, 401)

    def test_only_managers_can_run_company_rules_or_assign_work(self):
        self.assertEqual(self.post(role="sales_a").status_code, 403)
        self.assertEqual(self.create(role="sales_a").status_code, 403)

    def test_manual_creation_key_suppresses_duplicates(self):
        payload = {"idempotency_key": str(uuid.uuid4()), "due_at": (timezone.now() + timedelta(hours=1)).isoformat()}
        a = self.data(self.create(**payload)); b = self.data(self.create(**payload))
        self.assertEqual(a["id"], b["id"]); self.assertEqual(AutomationAction.objects.count(), 1)

    def test_creation_key_cannot_change_payload(self):
        payload = {"idempotency_key": str(uuid.uuid4()), "due_at": (timezone.now() + timedelta(hours=1)).isoformat()}
        self.data(self.create(**payload))
        self.assertEqual(self.create(**payload, title="Different synthetic work").status_code, 409)

    def test_department_assignment_rejects_wrong_role_or_tenant(self):
        self.assertEqual(self.create(assigned_to_id=str(self.fixture.people["accounts"].user.id)).status_code, 400)
        self.assertEqual(self.create(assigned_to_id=str(self.fixture.people["other_ceo"].user.id)).status_code, 400)

    def test_employee_completes_own_manual_task_with_audit(self):
        task = self.data(self.create())
        self.data(self.post(f"tasks/{task['id']}/", {"operation": "complete", "version": task["version"]}, "sales_a"))
        self.assertEqual(AutomationAction.objects.get().state, "closed")
        self.assertEqual(AutomationActionEvent.objects.order_by("-version").first().actor_id, self.fixture.people["sales_a"].user.id)

    def test_another_employee_cannot_complete_task_or_read_history(self):
        task = self.data(self.create())
        self.assertEqual(self.post(f"tasks/{task['id']}/", {"operation": "complete", "version": 1}, "sales_b").status_code, 404)
        self.assertEqual(self.client_for("other_ceo").get(BASE + f"tasks/{task['id']}/history/").status_code, 404)

    def test_stale_task_version_cannot_overwrite_assignment(self):
        task = self.data(self.create())
        self.data(self.post(f"tasks/{task['id']}/", {"operation": "assign", "version": 1, "assigned_to_id": str(self.fixture.people["sales_b"].user.id)}))
        self.assertEqual(self.post(f"tasks/{task['id']}/", {"operation": "complete", "version": 1}).status_code, 409)

    def test_notifications_are_private_to_current_recipient(self):
        self.data(self.create()); notice = AutomationNotice.objects.get()
        self.assertEqual(self.post(f"notices/{notice.id}/read/").status_code, 404)
        self.data(self.post(f"notices/{notice.id}/read/", role="sales_a"))
        self.assertEqual(self.overview("sales_a")["unread"], 0)

    def test_deactivated_assignee_becomes_unassigned_and_flags_ceo(self):
        self.data(self.post())
        member = self.fixture.people["sales_a"].membership; member.is_active = False; member.save()
        self.data(self.post())
        self.assertIsNone(AutomationAction.objects.get().assigned_to_id)
        self.assertEqual(AutomationNotice.objects.filter(kind="assignment_required").count(), 1)

    def test_lease_blocks_parallel_rule_runs(self):
        AutomationActionRun.objects.create(organization=self.fixture.org, lease_until=timezone.now() + timedelta(minutes=1))
        self.assertEqual(self.post().status_code, 409)
        self.assertFalse(AutomationAction.objects.exists())

    def test_rule_preserves_all_business_fields_and_does_not_send(self):
        before = list(FollowUp.all_objects.values())
        self.data(self.post()); self.overview()
        self.assertEqual(before, list(FollowUp.all_objects.values()))
        self.network.assert_not_called()

    def test_foreign_identity_fields_and_unknown_operations_rejected(self):
        self.assertEqual(self.create(organization_id=str(self.fixture.other.id)).status_code, 400)
        task = self.data(self.create())
        self.assertEqual(self.post(f"tasks/{task['id']}/", {"operation": "approve_payment", "version": 1}).status_code, 400)

    def test_worker_checks_current_license_before_generating_tasks(self):
        license = self.fixture.org.license; license.status = "suspended"; license.save()
        self.assertTrue(reconcile_organization(self.fixture.org.id)["skipped"])
        self.assertFalse(AutomationAction.objects.exists())

    @override_settings(AUTOMATION_TASK_ESCALATE_HOURS="invalid")
    def test_invalid_policy_fails_without_leaving_a_lease_or_partial_task(self):
        self.assertEqual(self.post().status_code, 400)
        self.assertFalse(AutomationAction.objects.exists())
        self.assertIsNone(AutomationActionRun.objects.get().lease_until)
