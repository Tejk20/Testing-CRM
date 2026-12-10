from unittest.mock import patch

from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.tokens import issue_tokens
from apps.integrations.models import WhatsAppSender
from tests.role_workspace_fixtures import seed_synthetic_workspace


BASE = "/api/v1/integrations/automation/whatsapp/"
TOKEN = "synthetic_token_for_whatsapp_tests"


@override_settings(AUTOMATION_MAIL_ENCRYPTION_KEY=Fernet.generate_key().decode())
class WhatsAppCampaignTests(TestCase):
    def setUp(self):
        self.fixture = seed_synthetic_workspace()

    def client_for(self, role):
        person = self.fixture.people[role]
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
        return client

    def configure(self, client, phone_number_id="123456789"):
        return client.put(BASE + "sender/", {
            "phone_number_id": phone_number_id, "access_token": TOKEN,
        }, format="json")

    def code(self):
        response = self.client_for("sales_a").post(BASE + "campaign/code/", {}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["data"]["code"]

    def send(self, code, recipients=None):
        return APIClient().post(BASE + "campaign/send/", {
            "template": "cloud_service_offer", "language": "en_US",
            "recipients": recipients if recipients is not None else [{"to": "12025550101", "name": "Priya"}],
        }, format="json", HTTP_X_CRM_WHATSAPP_CAMPAIGN=code)

    def test_sender_configuration_is_admin_only_and_tenant_scoped(self):
        self.assertEqual(self.configure(self.client_for("sales_a")).status_code, 403)
        response = self.configure(self.client_for("ceo"))
        self.assertEqual(response.status_code, 200, response.content)
        self.assertNotIn(TOKEN, response.content.decode())
        self.assertNotIn(TOKEN, WhatsAppSender.objects.get().encrypted_token)
        other = self.client_for("other_ceo").get(BASE + "sender/").json()["data"]
        self.assertFalse(other["configured"])

    @patch("apps.integrations.automation.whatsapp_views.send_template")
    def test_batch_uses_issuing_organization_and_cannot_replay(self, transport):
        transport.return_value = {"status": "accepted", "message_id": "wamid.synthetic"}
        self.assertEqual(self.configure(self.client_for("ceo")).status_code, 200)
        self.assertEqual(self.configure(self.client_for("other_ceo"), "987654321").status_code, 200)
        code = self.code()
        response = self.send(code)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["data"]["results"][0]["status"], "accepted")
        self.assertEqual(transport.call_args.args[0].phone_number_id, "123456789")
        self.assertEqual(transport.call_args.args[1], TOKEN)
        self.assertEqual(self.send(code).status_code, 409)
        transport.assert_called_once()

    @patch("apps.integrations.automation.whatsapp_views.send_template")
    def test_sender_rotation_invalidates_unused_code(self, transport):
        client = self.client_for("ceo")
        self.assertEqual(self.configure(client).status_code, 200)
        code = self.code()
        self.assertEqual(self.configure(client, "987654321").status_code, 200)
        self.assertEqual(self.send(code).status_code, 403)
        transport.assert_not_called()
