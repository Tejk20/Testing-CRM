"""Real JWT/RBAC API checks with synthetic data and network disabled."""
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from drf_spectacular.generators import SchemaGenerator
from rest_framework.test import APIClient

from apps.accounts.tokens import issue_tokens
from apps.core.tenancy import clear_current_org, tenant_context
from apps.integrations.automation.services import day_window, workspace
from apps.licensing.models import License
from apps.sales.models import FollowUp
from tests.role_workspace_fixtures import seed_synthetic_workspace

BASE = "/api/v1/integrations/automation/"


class RoleWorkspaceTests(TestCase):
    def setUp(self):
        self.fixture = seed_synthetic_workspace()
        self.network = patch("socket.socket.connect", side_effect=AssertionError("Network forbidden"))
        self.http = self.network.start()
        self.addCleanup(self.network.stop)
        self.addCleanup(clear_current_org)

    def client_for(self, key):
        person = self.fixture.people[key]
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
        return client

    def get(self, role="ceo", suffix="workspace/", **query):
        return self.client_for(role).get(BASE + suffix, query)

    def draft(self, as_role="ceo", template="prospect_followup_v1", record=None, **extra):
        return self.client_for(as_role).post(BASE + "email-drafts/", {
            "template_key": template, "record_id": str(record or self.fixture.lead_a.id), **extra,
        }, format="json")

    def data(self, response):
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["data"]

    def test_ceo_sees_only_own_organization_pending_work(self):
        data = self.data(self.get())
        sections = data["sections"]
        self.assertEqual(data["role"], "ceo")
        self.assertEqual(sections["followups"]["pending"], 2)
        self.assertEqual(sections["followups"]["overdue"], 1)
        self.assertEqual(sections["people_to_contact"]["count"], 3)
        self.assertEqual(sections["people_to_contact"]["unassigned"], 1)
        self.assertEqual(sections["draft_bookings"]["count"], 2)
        self.assertEqual(sections["accounts_review"]["pending_verification"], 1)
        self.assertEqual(sections["accounts_review"]["pending_approval"], 1)
        self.assertNotIn("Other tenant prospect", str(data))
        self.assertFalse(data["capabilities"]["mailbox_sync"])
        self.assertFalse(data["capabilities"]["email_sending"])

    def test_sales_sees_only_assigned_records_and_own_payments(self):
        data = self.data(self.get("sales_a"))
        self.assertEqual(data["scope"], "assigned_records")
        self.assertEqual(data["sections"]["followups"]["pending"], 1)
        self.assertEqual(data["sections"]["people_to_contact"]["count"], 1)
        self.assertEqual(data["sections"]["draft_bookings"]["count"], 1)
        self.assertEqual(data["sections"]["accounts_review"]["pending_approval"], 0)
        self.assertNotIn("prospect-b@example.test", str(data))

    def test_accounts_cannot_read_prospect_followups(self):
        data = self.data(self.get("accounts"))
        self.assertFalse(data["sections"]["followups"]["available"])
        self.assertTrue(data["sections"]["accounts_review"]["available"])
        self.assertEqual(self.data(self.get("accounts", "email-templates/"))["templates"], [])

    def test_operations_does_not_gain_company_wide_task_access(self):
        data = self.data(self.get("operations"))
        self.assertFalse(data["sections"]["followups"]["available"])
        self.assertFalse(data["sections"]["accounts_review"]["available"])
        self.assertIn("generic_employee_tasks", data["unavailable_sources"])

    def test_other_tenant_gets_its_own_workspace(self):
        data = self.data(self.get("other_ceo"))
        self.assertEqual(data["organization_id"], str(self.fixture.other.id))
        self.assertEqual(data["sections"]["followups"]["pending"], 1)
        self.assertNotIn("Synthetic prospect A", str(data))

    def test_anonymous_user_is_rejected(self):
        self.assertEqual(APIClient().get(BASE + "workspace/").status_code, 401)

    def test_revoked_membership_takes_effect_with_existing_token(self):
        client = self.client_for("ceo")
        member = self.fixture.people["ceo"].membership
        member.is_active = False
        member.save(update_fields=["is_active"])
        self.assertEqual(client.get(BASE + "workspace/").status_code, 401)

    def test_role_downgrade_takes_effect_with_existing_token(self):
        client = self.client_for("ceo")
        member = self.fixture.people["ceo"].membership
        member.role = "sales"
        member.save(update_fields=["role"])
        data = self.data(client.get(BASE + "workspace/"))
        self.assertEqual(data["sections"]["followups"]["pending"], 0)
        self.assertEqual(data["role"], "sales")

    def test_unlicensed_and_expired_organizations_are_rejected(self):
        self.fixture.plan.modules = ["crm", "finance"]
        self.fixture.plan.save(update_fields=["modules"])
        self.assertEqual(self.get().status_code, 403)
        self.fixture.plan.modules = ["crm", "finance", "automation"]
        self.fixture.plan.save(update_fields=["modules"])
        License.objects.filter(organization=self.fixture.org).update(valid_until=timezone.localdate() - timedelta(days=1))
        self.assertEqual(self.get().status_code, 403)

    def test_finance_and_crm_license_limits_are_not_bypassed(self):
        self.fixture.plan.modules = ["automation"]
        self.fixture.plan.save(update_fields=["modules"])
        sections = self.data(self.get())["sections"]
        self.assertFalse(sections["followups"]["available"])
        self.assertFalse(sections["accounts_review"]["available"])
        self.assertEqual(self.data(self.get(suffix="email-templates/"))["templates"], [])

    def test_ceo_template_catalog_and_sales_catalog_differ(self):
        ceo = self.data(self.get(suffix="email-templates/"))["templates"]
        sales = self.data(self.get("sales_a", "email-templates/"))["templates"]
        self.assertEqual(len(ceo), 4)
        self.assertEqual(len(sales), 2)

    def test_prospect_draft_uses_authorized_profile_and_is_not_sent(self):
        data = self.data(self.draft())
        self.assertEqual(data["to"], "prospect-a@example.test")
        self.assertIn("Synthetic prospect A", data["body"])
        self.assertIn("Synthetic ceo", data["body"])
        self.assertEqual(data["cc"], [])
        self.assertEqual(data["bcc"], [])
        self.assertFalse(data["sent"])
        self.assertFalse(data["sender"]["mailbox_connected"])
        self.http.assert_not_called()

    def test_cross_tenant_and_unassigned_sales_drafts_are_not_found(self):
        self.assertEqual(self.draft(record=self.fixture.other_lead.id).status_code, 404)
        self.assertEqual(self.draft("sales_a", record=self.fixture.lead_b.id).status_code, 404)
        self.assertEqual(self.draft("sales_a", record=self.fixture.unassigned.id).status_code, 404)

    def test_sales_can_draft_only_for_related_customers(self):
        self.data(self.draft("sales_a", "customer_followup_v1", self.fixture.contact.id))
        self.assertEqual(self.draft("sales_b", "customer_followup_v1", self.fixture.contact.id).status_code, 404)
        self.assertEqual(self.draft("sales_a", "customer_followup_v1", self.fixture.unrelated_contact.id).status_code, 404)

    def test_sales_cannot_use_ceo_internal_request_templates(self):
        self.assertEqual(self.draft("sales_a", "sales_update_request_v1", self.fixture.follow_a.id).status_code, 403)
        self.assertEqual(self.draft("accounts").status_code, 403)

    def test_ceo_internal_draft_resolves_active_assignee_not_browser_recipient(self):
        data = self.data(self.draft(template="sales_update_request_v1", record=self.fixture.follow_a.id))
        self.assertEqual(data["to"], "sales_a@example.test")
        self.assertIn("Synthetic prospect A", data["body"])
        self.assertIn("Recorded follow-up due:", data["body"])
        self.fixture.people["sales_a"].membership.is_active = False
        self.fixture.people["sales_a"].membership.save(update_fields=["is_active"])
        self.assertEqual(self.draft(template="task_reminder_v1", record=self.fixture.follow_a.id).status_code, 400)

    def test_missing_email_and_deleted_or_completed_records_cannot_create_drafts(self):
        self.assertEqual(self.draft(record=self.fixture.unassigned.id).status_code, 400)
        self.fixture.lead_a.soft_delete()
        self.assertEqual(self.draft().status_code, 404)
        self.assertEqual(self.draft(template="task_reminder_v1", record=self.fixture.follow_a.id).status_code, 404)
        self.fixture.follow_b.status = FollowUp.Status.COMPLETED
        self.fixture.follow_b.save(update_fields=["status"])
        self.assertEqual(self.draft(template="task_reminder_v1", record=self.fixture.follow_b.id).status_code, 404)

    def test_assignee_role_revocation_blocks_internal_draft(self):
        member = self.fixture.people["sales_a"].membership
        member.role = "operations"
        member.save(update_fields=["role"])
        self.assertEqual(self.draft(template="task_reminder_v1", record=self.fixture.follow_a.id).status_code, 400)

    def test_browser_cannot_override_recipient_role_tenant_or_provider(self):
        for field in ("to", "cc", "bcc", "organization_id", "role", "sender", "webhook_url", "send"):
            with self.subTest(field=field):
                self.assertEqual(self.draft(**{field: "untrusted"}).status_code, 400)
        self.assertEqual(self.get(organization_id=str(self.fixture.other.id)).status_code, 400)
        self.assertEqual(self.get(assigned_to=str(self.fixture.people["sales_b"].user.id)).status_code, 400)

    def test_invalid_query_and_template_data_fail_cleanly(self):
        self.assertEqual(self.get(limit=0).status_code, 400)
        self.assertEqual(self.get(limit=101).status_code, 400)
        self.assertEqual(self.draft(template="unrecognized").status_code, 400)
        self.assertEqual(self.draft(record="not-a-uuid").status_code, 400)

    def test_items_are_bounded_without_truncating_counts(self):
        section = self.data(self.get(limit=1))["sections"]["followups"]
        self.assertEqual(section["pending"], 2)
        self.assertEqual(len(section["items"]), 1)
        self.assertEqual(section["items"][0]["id"], str(self.fixture.follow_a.id))

    def test_mailbox_status_is_user_scoped_and_does_not_claim_connection(self):
        for role in ("ceo", "sales_a"):
            data = self.data(self.get(role, "mailbox-status/"))
            self.assertEqual(data["user_id"], str(self.fixture.people[role].user.id))
            self.assertFalse(data["connected"])
            self.assertFalse(data["send_enabled"])
        self.assertEqual(self.get(suffix="mailbox-status/", user_id="other").status_code, 400)

    def test_workspace_and_draft_make_no_database_writes(self):
        client = self.client_for("ceo")
        with CaptureQueriesContext(connection) as queries:
            self.data(client.get(BASE + "workspace/"))
            self.data(client.post(BASE + "email-drafts/", {
                "template_key": "prospect_followup_v1", "record_id": str(self.fixture.lead_a.id),
            }, format="json"))
        writes = [q["sql"] for q in queries if q["sql"].lstrip().upper().startswith(("INSERT", "UPDATE", "DELETE", "ALTER", "CREATE"))]
        self.assertEqual(writes, [])

    def test_services_require_explicit_authenticated_tenant_context(self):
        from rest_framework.exceptions import PermissionDenied
        clear_current_org()
        with self.assertRaises(PermissionDenied):
            workspace(self.fixture.people["ceo"].membership)
        with tenant_context(self.fixture.other.id), self.assertRaises(PermissionDenied):
            workspace(self.fixture.people["ceo"].membership)

    def test_dst_day_windows_use_local_calendar_days(self):
        start, end = day_window(datetime(2026, 3, 8, 12, tzinfo=UTC), "America/New_York")
        self.assertEqual(end - start, timedelta(hours=23))
        start, end = day_window(datetime(2026, 11, 1, 12, tzinfo=UTC), "America/New_York")
        self.assertEqual(end - start, timedelta(hours=25))

    def test_invalid_timezone_returns_validation_error(self):
        self.fixture.org.timezone = "Invalid/Timezone"
        self.fixture.org.save(update_fields=["timezone"])
        self.assertEqual(self.get().status_code, 400)
        self.assertEqual(self.draft(template="task_reminder_v1", record=self.fixture.follow_a.id).status_code, 400)

    def test_draft_header_text_drops_profile_control_characters(self):
        self.fixture.org.name = "Synthetic\r\nCompany\x00"
        self.fixture.org.save(update_fields=["name"])
        self.fixture.lead_a.name = "Contact\r\nName"
        self.fixture.lead_a.save(update_fields=["name"])
        data = self.data(self.draft())
        self.assertEqual(data["subject"], "Following up from Synthetic Company")
        self.assertIn("Hello Contact Name,", data["body"])
        self.assertNotIn("\x00", data["body"])

    def test_schema_lists_only_non_sending_automation_endpoints(self):
        paths = SchemaGenerator().get_schema(request=None, public=True)["paths"]
        for suffix in ("workspace/", "email-templates/", "email-drafts/", "mailbox-status/"):
            self.assertIn(BASE + suffix, paths)
        self.assertNotIn(BASE + "send/", paths)
