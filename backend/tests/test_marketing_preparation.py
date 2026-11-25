"""Predeployment feature tests: in-memory data and zero external network access."""
import csv
from datetime import date
import io
import json
from unittest.mock import patch
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient
from apps.accounts.tokens import issue_tokens
from apps.core.tenancy import clear_current_org
from apps.integrations.models import MarketingSiteSettings, MarketingAuditImport, AutomationAction, MailDelivery
from apps.integrations.automation.marketing_services import period_drop
from tests.role_workspace_fixtures import seed_synthetic_workspace

BASE = "/api/v1/integrations/automation/marketing/"
HEADERS = ["Address", "Status Code", "Content Type", "Title 1", "Meta Description 1", "H1-1"]


class MarketingPreparationTests(TestCase):
    def setUp(self):
        self.fixture = seed_synthetic_workspace()
        network = patch("socket.socket.connect", side_effect=AssertionError("Network forbidden"))
        self.network = network.start(); self.addCleanup(network.stop); self.addCleanup(clear_current_org)

    def client_for(self, role="ceo"):
        person = self.fixture.people[role]; client = APIClient()
        client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
        return client

    def get(self, path="", role="ceo", **params):
        return self.client_for(role).get(BASE + path, params)

    def post(self, path, data, role="ceo"):
        return self.client_for(role).post(BASE + path, data, format="json")

    def data(self, response):
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["data"]

    def configure(self, **extra):
        return self.post("configuration/", {"website_url": "https://example.test", "ga4_property_id": "123456789",
                        "search_console_property": "sc-domain:example.test", "version": 0, **extra})

    def upload(self, rows, *, headers=HEADERS, role="ceo"):
        text = io.StringIO(); writer = csv.writer(text); writer.writerow(headers); writer.writerows(rows)
        file = SimpleUploadedFile("synthetic-audit.csv", text.getvalue().encode(), content_type="text/csv")
        return self.client_for(role).post(BASE + "audits/", {"file": file}, format="multipart")

    def test_live_data_is_disconnected_and_not_replaced_with_fake_zero_metrics(self):
        value = self.data(self.get())
        self.assertEqual(value["mode"], "predeployment")
        self.assertIsNone(value["live_report"]["totals"])
        self.assertFalse(value["live_rules_enabled"])
        self.assertTrue(all(not row["verified"] and row["state"] == "not_connected" for row in value["connections"]))
        self.assertFalse(MarketingSiteSettings.objects.exists())
        self.network.assert_not_called()

    def test_anonymous_accounts_and_operations_are_rejected(self):
        self.assertEqual(APIClient().get(BASE).status_code, 401)
        for role in ("accounts", "operations"):
            self.assertEqual(self.get(role=role).status_code, 403)

    def test_sales_can_read_and_preview_but_cannot_configure_or_import(self):
        self.assertFalse(self.data(self.get(role="sales_a"))["can_manage"])
        self.assertEqual(self.get("demo-report/", "sales_a").status_code, 200)
        self.assertEqual(self.post("configuration/", {"website_url": "https://example.test", "version": 0}, "sales_a").status_code, 403)
        self.assertEqual(self.upload([["https://example.test/", 200, "text/html", "", "", ""]], role="sales_a").status_code, 403)

    def test_saving_identifiers_does_not_authorize_or_connect_google(self):
        value = self.data(self.configure())
        self.assertFalse(value["connected"])
        self.assertEqual(value["configuration"]["version"], 1)
        self.assertEqual(MarketingSiteSettings.objects.count(), 1)
        self.assertTrue(all(row["state"] == "not_connected" for row in self.data(self.get())["connections"]))
        self.network.assert_not_called()

    def test_settings_are_tenant_scoped(self):
        self.data(self.configure())
        self.assertEqual(self.data(self.get(role="other_ceo"))["configuration"]["website_url"], "")
        self.assertEqual(self.data(self.get(role="sales_a"))["configuration"]["website_url"], "https://example.test")

    def test_stale_configuration_cannot_overwrite_a_saved_change(self):
        self.data(self.configure())
        self.assertEqual(self.configure(website_url="https://different.test", search_console_property="sc-domain:different.test").status_code, 409)
        self.assertEqual(MarketingSiteSettings.objects.get().version, 1)

    def test_configuration_rejects_secret_and_identity_fields(self):
        self.assertEqual(self.configure(client_secret="synthetic-not-a-secret").status_code, 400)
        self.assertEqual(self.configure(organization_id=str(self.fixture.other.id)).status_code, 400)
        self.assertFalse(MarketingSiteSettings.objects.exists())

    def test_nonpublic_or_credential_bearing_website_origins_are_rejected(self):
        for origin in ("http://localhost:5174", "http://127.0.0.1", "https://user:secret@example.test", "https://example.test/private", "https://example.test?token=synthetic", "file:///C:/private", "https://a.-bad.test"):
            self.assertEqual(self.configure(website_url=origin).status_code, 400, origin)

    def test_ga4_measurement_ids_and_wrong_search_properties_are_rejected(self):
        self.assertEqual(self.configure(ga4_property_id="G-SYNTHETIC").status_code, 400)
        self.assertEqual(self.configure(search_console_property="sc-domain:other.test").status_code, 400)
        self.assertEqual(self.configure(search_console_property="https://other.test/").status_code, 400)

    def test_demo_is_explicitly_synthetic_and_date_filter_is_inclusive(self):
        value = self.data(self.get("demo-report/", start="2026-11-01", end="2026-11-03"))
        self.assertEqual(value["mode"], "synthetic_demo")
        self.assertEqual(len(value["daily"]), 3)
        self.assertEqual(value["totals"]["active_users"], sum(row["active_users"] for row in value["daily"]))
        self.assertIn("not measured", value["message"])
        self.assertFalse(MarketingAuditImport.objects.exists())

    def test_demo_rejects_reversed_or_oversized_date_ranges(self):
        self.assertEqual(self.get("demo-report/", start="2026-11-03", end="2026-11-01").status_code, 400)
        self.assertEqual(self.get("demo-report/", start="2026-01-01", end="2026-11-01").status_code, 400)

    def test_audit_reports_only_matching_internal_urls_and_html_checks(self):
        self.data(self.configure())
        value = self.data(self.upload([
            ["https://example.test/offers", 200, "text/html", "", "", ""],
            ["https://example.test/missing", 404, "text/html", "", "", ""],
            ["https://example.test/app.js", 200, "application/javascript", "", "", ""],
            ["https://outside.test/page", 500, "text/html", "", "", ""],
        ]))["audit"]
        self.assertEqual(value["urls_scanned"], 3)
        self.assertEqual(value["ignored_external_urls"], 1)
        self.assertEqual(value["counts"], {"missing_title": 1, "missing_meta_description": 1, "missing_h1": 1, "broken_or_failed_url": 1})
        self.assertEqual(value["source"], "uploaded_screaming_frog_csv")

    def test_audit_strips_query_secrets_and_deduplicates_url_variants(self):
        self.data(self.configure())
        value = self.data(self.upload([
            ["https://example.test/offers?token=synthetic-private#private", 404, "text/html", "", "", ""],
            ["https://example.test/offers?campaign=different", 404, "text/html", "", "", ""],
        ]))["audit"]
        self.assertEqual(value["urls_scanned"], 1)
        self.assertNotIn("synthetic-private", json.dumps(MarketingAuditImport.objects.get().summary))
        self.assertEqual(value["findings"][0]["url"], "https://example.test/offers")

    def test_repeated_audit_import_returns_the_same_report_without_duplicates(self):
        self.data(self.configure()); rows = [["https://example.test/offers", 404, "text/html", "", "", ""]]
        a = self.data(self.upload(rows)); b = self.data(self.upload(rows))
        self.assertEqual(a["audit"]["id"], b["audit"]["id"])
        self.assertTrue(b["duplicate"])
        self.assertEqual(MarketingAuditImport.objects.count(), 1)

    def test_audits_are_hidden_from_other_tenants_and_after_website_change(self):
        self.data(self.configure()); self.data(self.upload([["https://example.test/", 404, "text/html", "", "", ""]]))
        self.assertIsNone(self.data(self.get(role="other_ceo"))["latest_audit"])
        self.data(self.configure(website_url="https://new.test", search_console_property="", version=1))
        self.assertIsNone(self.data(self.get())["latest_audit"])

    def test_import_deduplication_includes_the_configured_website(self):
        rows = [["https://example.test/", 404, "text/html", "", "", ""], ["https://new.test/", 500, "text/html", "", "", ""]]
        self.data(self.configure()); first = self.data(self.upload(rows))
        self.data(self.configure(website_url="https://new.test", search_console_property="", version=1))
        second = self.data(self.upload(rows))
        self.assertFalse(second["duplicate"])
        self.assertNotEqual(first["audit"]["id"], second["audit"]["id"])
        self.assertEqual(second["audit"]["findings"][0]["url"], "https://new.test/")

    def test_wrong_website_or_missing_configuration_cannot_import_audit(self):
        rows = [["https://wrong.test/", 404, "text/html", "", "", ""]]
        self.assertEqual(self.upload(rows).status_code, 400)
        self.data(self.configure()); self.assertEqual(self.upload(rows).status_code, 400)
        self.assertFalse(MarketingAuditImport.objects.exists())

    def test_missing_optional_columns_do_not_invent_missing_title_findings(self):
        self.data(self.configure())
        value = self.data(self.upload([["https://example.test/", 200, "text/html"]], headers=HEADERS[:3]))["audit"]
        self.assertEqual(value["counts"], {})
        self.assertIn("title_1", value["missing_check_columns"])

    def test_bad_csv_or_more_than_500_rows_has_no_partial_write(self):
        self.data(self.configure())
        self.assertEqual(self.upload([["https://example.test/", "not-a-status", "text/html", "", "", ""]]).status_code, 400)
        self.assertEqual(self.upload([["https://example.test/", 200]], headers=["Address", "Status Code"]).status_code, 400)
        rows = [[f"https://example.test/{number}", 404, "text/html", "", "", ""] for number in range(501)]
        self.assertEqual(self.upload(rows).status_code, 400)
        self.assertFalse(MarketingAuditImport.objects.exists())

    def test_invalid_utf8_and_oversized_uploads_are_rejected(self):
        self.data(self.configure())
        for content in (b"\xff\xfe\xff", b"x" * (1024 * 1024 + 1)):
            response = self.client_for().post(BASE + "audits/", {"file": SimpleUploadedFile("synthetic.csv", content)}, format="multipart")
            self.assertEqual(response.status_code, 400)

    def test_csv_formula_text_is_not_executed_or_retained(self):
        self.data(self.configure())
        self.data(self.upload([["https://example.test/", 200, "text/html", '=HYPERLINK("https://outside.test")', "safe", "safe"]]))
        self.assertNotIn("HYPERLINK", json.dumps(MarketingAuditImport.objects.get().summary))

    def test_event_validation_never_stores_or_transmits_an_event(self):
        before = (AutomationAction.objects.count(), MailDelivery.objects.count())
        value = self.data(self.post("events/validate/", {"event_name": "generate_lead", "properties": {"form_id": "enquiry_form", "channel": "email", "page_path": "/offers"}}))
        self.assertTrue(value["valid"]); self.assertFalse(value["sent"]); self.assertFalse(value["stored"])
        self.assertEqual(before, (AutomationAction.objects.count(), MailDelivery.objects.count()))
        self.network.assert_not_called()

    def test_personal_or_unapproved_event_fields_and_query_paths_are_rejected(self):
        for properties in ({"email": "person@example.test"}, {"form_id": "person@example.test"}, {"page_path": "/?email=private"}, {"page_path": "/customer/123456789"}, {"free_text": "private"}):
            self.assertEqual(self.post("events/validate/", {"event_name": "generate_lead", "properties": properties}).status_code, 400)

    def test_rule_preview_uses_labelled_sources_and_creates_no_real_actions(self):
        before = (AutomationAction.objects.count(), MailDelivery.objects.count())
        value = self.data(self.get("rules/preview/"))
        self.assertEqual(value["mode"], "dry_run_only")
        self.assertEqual(value["tasks_created"], 0); self.assertEqual(value["emails_sent"], 0)
        self.assertEqual(value["evaluations"][0]["source"], "synthetic_example")
        self.assertIsNone(value["evaluations"][1]["matched"])
        self.assertEqual(before, (AutomationAction.objects.count(), MailDelivery.objects.count()))

    def test_rule_preview_can_use_uploaded_evidence_without_executing(self):
        self.data(self.configure()); self.data(self.upload([["https://example.test/", 500, "text/html", "", "", ""]]))
        value = self.data(self.get("rules/preview/"))["evaluations"][-1]
        self.assertEqual(value["source"], "uploaded_audit"); self.assertTrue(value["matched"])
        self.assertFalse(AutomationAction.objects.exists())

    def test_small_baselines_do_not_generate_percentage_alerts(self):
        self.assertFalse(period_drop(0, 0, threshold_percent=25)["matched"])
        self.assertFalse(period_drop(0, 20, threshold_percent=25)["matched"])
        self.assertTrue(period_drop(70, 120, threshold_percent=25)["matched"])
        self.assertFalse(period_drop(130, 120, threshold_percent=25)["matched"])

    def test_license_gate_is_preserved(self):
        license = self.fixture.org.license; license.status = "suspended"; license.save()
        self.assertEqual(self.get().status_code, 403)
