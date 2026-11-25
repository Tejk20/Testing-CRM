"""Synthetic predeployment demonstration. Never uses the live database or network."""
import importlib.util
import json
import os
from pathlib import Path
import secrets
import sys
from unittest.mock import patch


def run_demo():
    root = Path(__file__).resolve().parent
    sys.path.insert(0, str(root / "backend"))
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
    from django.conf import settings
    if settings.configured: raise RuntimeError("Run in a fresh Python process.")
    settings.DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
    settings.SECRET_KEY = secrets.token_urlsafe(48); settings.ALLOWED_HOSTS = ["testserver"]
    import django
    django.setup()
    from django.core.files.uploadedfile import SimpleUploadedFile
    from django.core.management import call_command
    from rest_framework.test import APIClient
    from apps.accounts.tokens import issue_tokens
    from apps.integrations.models import AutomationAction, MailDelivery
    spec = importlib.util.spec_from_file_location("synthetic_marketing_fixtures", root / "backend/tests/role_workspace_fixtures.py")
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    base = "/api/v1/integrations/automation/marketing/"
    with patch("socket.socket.connect", side_effect=AssertionError("External network forbidden")) as network:
        call_command("migrate", verbosity=0, interactive=False)
        fixture = module.seed_synthetic_workspace(); person = fixture.people["ceo"]
        before = (AutomationAction.objects.count(), MailDelivery.objects.count())
        client = APIClient(); client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
        def data(response):
            assert response.status_code == 200, "Synthetic marketing API operation failed"
            return response.json()["data"]
        saved = data(client.post(base + "configuration/", {"website_url": "https://example.test", "version": 0}, format="json"))
        report = data(client.get(base + "demo-report/", {"start": "2026-11-01", "end": "2026-11-03"}))
        file = SimpleUploadedFile("synthetic.csv", (root / "docs/marketing_audit_sample.csv").read_bytes(), content_type="text/csv")
        audit = data(client.post(base + "audits/", {"file": file}, format="multipart"))["audit"]
        preview = data(client.get(base + "rules/preview/"))
        assert before == (AutomationAction.objects.count(), MailDelivery.objects.count())
        assert network.call_count == 0 and not saved["connected"]
        return {"mode": "synthetic_in_memory_demo", "live_connected": saved["connected"], "report_mode": report["mode"],
                "demo_days": len(report["daily"]), "audit_urls": audit["urls_scanned"], "audit_findings": audit["counts"],
                "rule_mode": preview["mode"], "new_tasks": preview["tasks_created"], "external_calls": network.call_count, "real_emails_sent": 0}


if __name__ == "__main__":
    print(json.dumps(run_demo(), indent=2))
