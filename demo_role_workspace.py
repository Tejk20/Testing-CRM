r"""Run native role workspace APIs against a disposable in-memory Django database.

From the repository root:
  .\backend\.venv\Scripts\python.exe demo_role_workspace.py

No server, Make scenario, Gmail connection or existing database is used.
"""
import importlib.util
import json
import os
import secrets
import sys
from pathlib import Path
from unittest.mock import patch


def run_demo():
    sys.path.insert(0, str(Path(__file__).resolve().parent / "backend"))
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
    import django
    from django.conf import settings

    if settings.configured:
        raise RuntimeError("Run this demo in a fresh standalone Python process.")
    settings.DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
    settings.SECRET_KEY = secrets.token_urlsafe(48)
    settings.ALLOWED_HOSTS = ["testserver"]
    django.setup()

    from django.core.management import call_command
    from django.db import connections
    from rest_framework.test import APIClient

    from apps.accounts.tokens import issue_tokens
    fixture_path = Path(__file__).resolve().parent / "backend" / "tests" / "role_workspace_fixtures.py"
    spec = importlib.util.spec_from_file_location("automation_demo_fixtures", fixture_path)
    fixture_module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(fixture_module)

    with patch("socket.socket.connect", side_effect=AssertionError("External network forbidden")) as network:
        call_command("migrate", verbosity=0, interactive=False)
        fixture = fixture_module.seed_synthetic_workspace()
        result = {"mode": "synthetic_in_memory_demo", "provider_calls": 0, "real_emails_sent": 0, "roles": {}}
        ceo_client = None
        for role in ("ceo", "sales_a", "accounts", "operations"):
            person = fixture.people[role]
            client = APIClient()
            client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
            response = client.get("/api/v1/integrations/automation/workspace/")
            if response.status_code != 200:
                raise AssertionError(f"Role workspace failed: {role}")
            data = response.json()["data"]
            result["roles"][role] = {
                "scope": data["scope"],
                "pending_followups": data["sections"]["followups"].get("pending", "not_permitted"),
                "accounts_review_available": data["sections"]["accounts_review"]["available"],
                "capabilities": data["capabilities"],
            }
            if role == "ceo":
                ceo_client = client
        response = ceo_client.post("/api/v1/integrations/automation/email-drafts/", {
            "template_key": "sales_update_request_v1", "record_id": str(fixture.follow_a.id),
        }, format="json")
        if response.status_code != 200:
            raise AssertionError("CEO draft failed")
        draft = response.json()["data"]
        result["ceo_draft"] = {field: draft[field] for field in ("to", "subject", "body", "mode", "sent")}
        assert network.call_count == 0
    connections.close_all()
    return result


if __name__ == "__main__":
    print(json.dumps(run_demo(), indent=2))
