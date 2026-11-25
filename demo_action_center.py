"""Disposable synthetic demo: task creation, employee notice, CEO escalation, source completion."""
import importlib.util
import json
import os
from pathlib import Path
import secrets
import sys
from datetime import timedelta
from unittest.mock import patch


def run_demo():
    sys.path.insert(0, str(Path(__file__).resolve().parent / "backend"))
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
    from django.conf import settings
    if settings.configured:
        raise RuntimeError("Run in a fresh Python process.")
    settings.DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}
    settings.SECRET_KEY = secrets.token_urlsafe(48)
    settings.ALLOWED_HOSTS = ["testserver"]
    import django
    django.setup()
    from django.core.management import call_command
    from django.utils import timezone
    from rest_framework.test import APIClient
    from apps.accounts.tokens import issue_tokens
    from apps.integrations.models import AutomationAction
    fixture_path = Path(__file__).resolve().parent / "backend/tests/role_workspace_fixtures.py"
    spec = importlib.util.spec_from_file_location("synthetic_action_fixtures", fixture_path)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    base = "/api/v1/integrations/automation/action-center/"
    with patch("socket.socket.connect", side_effect=AssertionError("External network forbidden")) as network:
        call_command("migrate", verbosity=0, interactive=False)
        fixture = module.seed_synthetic_workspace()
        def client(role):
            person = fixture.people[role]; value = APIClient()
            value.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
            return value
        def data(response):
            assert response.status_code == 200, "Synthetic API operation failed"
            return response.json()["data"]
        ceo, employee = client("ceo"), client("sales_a")
        source = fixture.follow_a
        source.due_at = timezone.now() - timedelta(hours=25)
        source.save()  # Committed change invokes the automation projection.
        before = data(ceo.get(base)); owner = data(employee.get(base))
        assert before["counts"]["open"] == 1 and before["counts"]["escalated"] == 1
        assert owner["counts"]["open"] == 1 and owner["unread"] >= 1
        data(employee.post(f"/api/v1/followups/{source.id}/complete/", {}, format="json"))
        after = data(ceo.get(base))
        task = AutomationAction.objects.get(organization=fixture.org, source_id=source.id)
        assert task.state == "closed" and after["counts"]["open"] == 0
        assert network.call_count == 0
        return {"mode": "synthetic_in_memory", "created_tasks": before["counts"]["open"],
                "employee_notifications": owner["unread"], "ceo_escalations": before["counts"]["escalated"],
                "after_sales_completion": task.state, "remaining_open": after["counts"]["open"],
                "external_calls": network.call_count, "real_emails_sent": 0}


if __name__ == "__main__":
    print(json.dumps(run_demo(), indent=2))
