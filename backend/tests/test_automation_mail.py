"""Mailbox integration tests: real auth/database, mocked Google transport, no network."""
import base64
from datetime import timedelta
from email import message_from_bytes
import uuid
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from cryptography.fernet import Fernet
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.tokens import issue_tokens
from apps.core.tenancy import clear_current_org, tenant_context
from apps.integrations.automation import mail_services as mail
from apps.integrations.automation.gmail_provider import ProviderError, SCOPES, message_payload
from apps.integrations.models import AutomationMailbox, MailDelivery, MailDraft, MailMessage, MailOAuthAttempt
from tests.role_workspace_fixtures import seed_synthetic_workspace

BASE = "/api/v1/integrations/automation/"
SETUP = dict(AUTOMATION_MAIL_ENCRYPTION_KEY=Fernet.generate_key().decode(),
             AUTOMATION_GMAIL_ENABLED="true", AUTOMATION_GMAIL_CLIENT_ID="synthetic-client",
             AUTOMATION_GMAIL_CLIENT_SECRET="synthetic-not-a-credential",
             AUTOMATION_GMAIL_REDIRECT_URI="http://localhost:5174/automation/oauth/callback",
             AUTOMATION_GMAIL_ENABLE_SEND="true", AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT="false",
             AUTOMATION_GMAIL_APPROVED_RECIPIENTS="recipient@example.test",
             AUTOMATION_GMAIL_DAILY_LIMIT="2")


def provider_message(message_id="abc123", *, sender="sender@example.test", rfc_id="<original@example.test>", labels=None):
    return {"id": message_id, "threadId": "thread123", "internalDate": "1795000000000",
            "labelIds": labels if labels is not None else ["INBOX"], "payload": {
                "mimeType": "text/plain", "headers": [{"name": k, "value": v} for k, v in {
                    "From": sender, "To": "ceo@example.test", "Subject": "Synthetic enquiry",
                    "Message-ID": rfc_id}.items()],
                "body": {"data": base64.urlsafe_b64encode(b"Private synthetic body").decode()}}}


@override_settings(**SETUP)
class AutomationMailTests(TestCase):
    def setUp(self):
        self.fixture = seed_synthetic_workspace()
        net = patch("socket.socket.connect", side_effect=AssertionError("External network forbidden"))
        self.network = net.start(); self.addCleanup(net.stop)
        transport = patch("apps.integrations.automation.mail_services.GmailProvider", autospec=True)
        self.provider = transport.start().return_value; self.addCleanup(transport.stop)
        self.addCleanup(clear_current_org)
        self.provider.profile.return_value = {"emailAddress": "ceo@example.test", "historyId": "100"}
        self.provider.exchange.return_value = {"access_token": "synthetic-access", "refresh_token": "synthetic-refresh",
                                              "expires_in": 3600, "scope": " ".join(SCOPES)}
        self.provider.refresh.return_value = {"access_token": "renewed-synthetic", "expires_in": 3600}
        self.provider.initial_messages.return_value = {"messages": [{"id": "abc123"}]}
        self.provider.message.return_value = provider_message()
        self.provider.send.return_value = {"id": "sent123", "threadId": "thread123"}
        self.provider.find_sent.return_value = {"messages": []}

    def client_for(self, role="ceo"):
        person = self.fixture.people[role]
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION="Bearer " + issue_tokens(person.user, person.membership)["access"])
        return client

    def post(self, path, data=None, role="ceo"):
        return self.client_for(role).post(BASE + path, data or {}, format="json")

    def get(self, path, role="ceo"):
        return self.client_for(role).get(BASE + path)

    def data(self, response):
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["data"]

    def connected(self, role="ceo"):
        person = self.fixture.people[role]
        box = AutomationMailbox.objects.create(organization=person.membership.organization, user=person.user,
                                                status="connected")
        box.tokens_ciphertext = mail.sealed(box, {"access_token": "synthetic-access", "refresh_token": "synthetic-refresh",
                           "expires_at": (timezone.now() + timedelta(hours=1)).isoformat()})
        box.identity_ciphertext = mail.sealed(box, {"email": person.user.email})
        box.save()
        return box

    def draft(self, **extra):
        return self.data(self.post("mail/drafts/", {"to": "recipient@example.test", "subject": "Synthetic hello",
                                                  "body": "Synthetic body", **extra}))

    def send(self, draft, key=None, **extra):
        return self.post(f"mail/drafts/{draft['id']}/send/", {"idempotency_key": str(key or uuid.uuid4()),
                        "dry_run": False, "confirm_send": True, **extra})

    def test_missing_configuration_does_not_call_google(self):
        with override_settings(AUTOMATION_MAIL_ENCRYPTION_KEY=""):
            self.assertFalse(self.data(self.get("mailbox-status/"))["configuration_ready"])
            self.assertEqual(self.post("mail/oauth/start/").status_code, 503)
        self.provider.exchange.assert_not_called()

    def test_authentication_and_license_are_required(self):
        self.assertEqual(APIClient().get(BASE + "mail/messages/").status_code, 401)
        license = self.fixture.org.license; license.status = "revoked"; license.save()
        self.assertEqual(self.get("mail/messages/").status_code, 403)

    def test_oauth_state_pkce_and_owner_bound_encryption(self):
        start = self.data(self.post("mail/oauth/start/"))
        query = parse_qs(urlparse(start["authorization_url"]).query)
        self.assertEqual(query["code_challenge_method"], ["S256"])
        self.assertEqual(query["state"], [start["state"]])
        attempt = MailOAuthAttempt.objects.get()
        self.assertNotIn(start["state"], attempt.state_digest)
        result = self.data(self.post("mail/oauth/complete/", {"state": start["state"], "code": "synthetic-code"}))
        self.assertTrue(result["connected"])
        box = AutomationMailbox.objects.get()
        self.assertNotIn("synthetic-access", box.tokens_ciphertext)
        self.assertNotIn("ceo@example.test", box.identity_ciphertext)
        self.assertEqual(self.post("mail/oauth/complete/", {"state": start["state"], "code": "synthetic-code"}).status_code, 400)
        self.provider.exchange.assert_called_once()

    def test_wrong_user_cannot_consume_oauth_state(self):
        state = self.data(self.post("mail/oauth/start/"))["state"]
        self.assertEqual(self.post("mail/oauth/complete/", {"state": state, "code": "test"}, "sales_a").status_code, 400)
        self.provider.exchange.assert_not_called()
        self.assertIsNone(MailOAuthAttempt.objects.get().consumed_at)

    def test_expired_oauth_state_is_rejected(self):
        state = self.data(self.post("mail/oauth/start/"))["state"]
        MailOAuthAttempt.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.post("mail/oauth/complete/", {"state": state, "code": "test"}).status_code, 400)
        self.provider.exchange.assert_not_called()

    def test_google_address_must_match_signed_in_user(self):
        state = self.data(self.post("mail/oauth/start/"))["state"]
        self.provider.profile.return_value["emailAddress"] = "somebodyelse@example.test"
        self.assertEqual(self.post("mail/oauth/complete/", {"state": state, "code": "test"}).status_code, 400)
        self.assertFalse(AutomationMailbox.objects.exists())

    def test_missing_scope_is_rejected(self):
        state = self.data(self.post("mail/oauth/start/"))["state"]
        self.provider.exchange.return_value["scope"] = "https://www.googleapis.com/auth/gmail.send"
        self.assertEqual(self.post("mail/oauth/complete/", {"state": state, "code": "test"}).status_code, 400)
        self.provider.profile.assert_not_called()

    def test_sync_caches_encrypted_message_and_read_is_local(self):
        self.connected()
        self.data(self.post("mail/sync/"))
        row = MailMessage.objects.get()
        self.assertNotIn("Private synthetic body", row.payload_ciphertext)
        items = self.data(self.get("mail/messages/"))["items"]
        self.assertEqual(items[0]["subject"], "Synthetic enquiry")
        self.assertEqual(self.data(self.get(f"mail/messages/{row.id}/"))["body"], "Private synthetic body")
        self.assertEqual(self.data(self.post(f"mail/messages/{row.id}/read/"))["scope"], "crm_only")
        self.assertEqual(self.network.call_count, 0)

    def test_ceo_cannot_access_employee_inbox_or_drafts(self):
        self.connected("sales_a")
        self.data(self.post("mail/sync/", role="sales_a"))
        row = MailMessage.objects.get()
        self.assertEqual(self.get(f"mail/messages/{row.id}/").status_code, 404)
        draft = self.data(self.post("mail/drafts/", {"body": "Test", "reply_to_id": str(row.id)}, "sales_a"))
        self.assertEqual(self.get(f"mail/drafts/{draft['id']}/").status_code, 404)
        self.assertEqual(self.data(self.get("mail/messages/"))["count"], 0)

    def test_cross_organization_mailbox_is_hidden(self):
        self.connected(); self.data(self.post("mail/sync/"))
        row = MailMessage.objects.get()
        self.assertEqual(self.get(f"mail/messages/{row.id}/", "other_ceo").status_code, 404)

    def test_ciphertext_cannot_be_swapped_between_owners(self):
        a = self.connected(); b = self.connected("sales_a")
        b.tokens_ciphertext = a.tokens_ciphertext
        with self.assertRaises(mail.MailConfigurationError):
            mail.opened(b, b.tokens_ciphertext)

    def test_partial_sync_failure_preserves_cursor_and_cache(self):
        box = self.connected(); box.history_id = "100"; box.save()
        self.provider.history.return_value = {"historyId": "101", "history": [{"messages": [{"id": "abc123"}]}]}
        self.provider.message.side_effect = ProviderError("timeout")
        self.assertEqual(self.post("mail/sync/").status_code, 502)
        box.refresh_from_db(); self.assertEqual(box.history_id, "100"); self.assertIsNone(box.sync_until)
        self.assertFalse(MailMessage.objects.exists())

    def test_expired_history_requires_explicit_recent_refresh(self):
        box = self.connected(); box.history_id = "100"; box.save()
        self.provider.history.side_effect = ProviderError("expired", 404)
        self.assertEqual(self.post("mail/sync/").status_code, 400)
        self.provider.initial_messages.assert_not_called()
        self.data(self.post("mail/sync/", {"full": True}))
        self.provider.initial_messages.assert_called_once()

    def test_incremental_archive_removes_message_from_inbox(self):
        self.connected(); self.data(self.post("mail/sync/"))
        self.provider.history.return_value = {"historyId": "101", "history": [{"labelsRemoved": [{"message": {"id": "abc123"}}]}]}
        self.provider.message.return_value = provider_message(labels=[])
        self.data(self.post("mail/sync/"))
        self.assertEqual(self.data(self.get("mail/messages/"))["count"], 0)

    def test_sync_lease_blocks_parallel_sync(self):
        box = self.connected(); box.sync_until = timezone.now() + timedelta(minutes=1); box.save()
        self.assertEqual(self.post("mail/sync/").status_code, 409)
        self.provider.initial_messages.assert_not_called()

    def test_expired_access_token_refreshes_without_resending(self):
        box = self.connected()
        box.tokens_ciphertext = mail.sealed(box, {"access_token": "old", "refresh_token": "synthetic-refresh",
                        "expires_at": (timezone.now() - timedelta(minutes=1)).isoformat()}); box.save()
        self.data(self.post("mail/sync/"))
        self.provider.refresh.assert_called_once_with("synthetic-refresh")
        self.provider.initial_messages.assert_called_once_with("renewed-synthetic")

    def test_refresh_failure_requires_reauthorization(self):
        box = self.connected()
        box.tokens_ciphertext = mail.sealed(box, {"access_token": "old", "refresh_token": "synthetic-refresh",
                        "expires_at": (timezone.now() - timedelta(minutes=1)).isoformat()}); box.save()
        self.provider.refresh.side_effect = ProviderError("expired", 400)
        self.assertEqual(self.post("mail/sync/").status_code, 502)
        box.refresh_from_db(); self.assertEqual(box.status, "reauth_required")

    def test_disconnect_wipes_sensitive_cache_and_tokens(self):
        box = self.connected(); self.data(self.post("mail/sync/")); self.draft()
        self.assertFalse(self.data(self.post("mail/disconnect/"))["connected"])
        box.refresh_from_db(); self.assertEqual(box.tokens_ciphertext, "")
        self.assertFalse(MailMessage.objects.exists()); self.assertFalse(MailDraft.objects.exists())

    def test_html_is_converted_to_inert_text(self):
        raw = provider_message(); raw["payload"]["mimeType"] = "text/html"
        raw["payload"]["body"]["data"] = base64.urlsafe_b64encode(b'<script>secret()</script><p>Hello</p><img src="https://tracking.invalid/">').decode()
        text = message_payload(raw)["body"]
        self.assertIn("Hello", text); self.assertNotIn("secret", text); self.assertNotIn("tracking", text)

    def test_default_send_is_dry_run_and_no_reservation(self):
        draft = self.draft()
        result = self.data(self.post(f"mail/drafts/{draft['id']}/send/", {"idempotency_key": str(uuid.uuid4())}))
        self.assertEqual(result["mode"], "dry_run"); self.assertFalse(MailDelivery.objects.exists())
        self.provider.send.assert_not_called()

    def test_send_requires_enablement_and_explicit_confirmation(self):
        self.connected(); draft = self.draft()
        self.assertEqual(self.send(draft, confirm_send=False).status_code, 400)
        with override_settings(AUTOMATION_GMAIL_ENABLE_SEND="false"):
            self.assertEqual(self.send(draft).status_code, 400)
        self.provider.send.assert_not_called()

    def test_recipient_allowlist_cannot_be_overridden(self):
        self.connected(); draft = self.draft(to="unapproved@example.test")
        self.assertEqual(self.send(draft).status_code, 400)
        self.assertEqual(self.post("mail/drafts/", {"to": "recipient@example.test", "subject": "Hi", "body": "Hi", "cc": "other@example.test"}).status_code, 400)
        self.provider.send.assert_not_called()

    def test_header_injection_rejected(self):
        self.assertEqual(self.post("mail/drafts/", {"to": "recipient@example.test", "subject": "Hi\r\nBcc: other@example.test", "body": "Hi"}).status_code, 400)

    @override_settings(AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT="true", AUTOMATION_GMAIL_APPROVED_RECIPIENTS="")
    def test_normal_mail_mode_allows_a_valid_address_outside_test_allowlist(self):
        self.connected()
        status = self.data(self.get("mailbox-status/"))
        self.assertTrue(status["send_enabled"])
        self.assertEqual(status["recipient_mode"], "any_valid_address")
        result = self.data(self.send(self.draft(to="another-person@example.test")))
        self.assertEqual(result["state"], "sent")
        mime = message_from_bytes(self.provider.send.call_args.args[1])
        self.assertEqual(mime["To"], "another-person@example.test")
        self.assertIsNone(mime["Cc"]); self.assertIsNone(mime["Bcc"])
        self.provider.send.assert_called_once()

    @override_settings(AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT="true")
    def test_normal_mail_mode_still_rejects_invalid_or_multiple_recipients(self):
        for recipient in ("invalid-address", "a@example.test,b@example.test", "a@example.test\r\nBcc: b@example.test"):
            response = self.post("mail/drafts/", {"to": recipient, "subject": "Synthetic", "body": "Synthetic"})
            self.assertEqual(response.status_code, 400)
        self.provider.send.assert_not_called()

    @override_settings(AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT="true", AUTOMATION_GMAIL_ENABLE_SEND="false")
    def test_normal_mail_mode_preserves_sending_disable_switch(self):
        self.connected()
        self.assertFalse(self.data(self.get("mailbox-status/"))["send_enabled"])
        self.assertEqual(self.send(self.draft(to="another-person@example.test")).status_code, 400)
        self.provider.send.assert_not_called()

    @override_settings(AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT="true")
    def test_normal_mail_mode_still_requires_explicit_send_confirmation(self):
        self.connected()
        self.assertEqual(self.send(self.draft(to="another-person@example.test"), confirm_send=False).status_code, 400)
        self.provider.send.assert_not_called()

    def test_success_requires_actual_gmail_id_and_one_send(self):
        self.connected(); draft = self.draft(); key = uuid.uuid4()
        result = self.data(self.send(draft, key))
        self.assertEqual(result["state"], "sent"); self.assertEqual(result["message_id"], "sent123")
        self.assertNotIn("delivered", result)
        self.assertEqual(self.data(self.send(draft, key))["id"], result["id"])
        self.provider.send.assert_called_once()
        mime = message_from_bytes(self.provider.send.call_args.args[1])
        self.assertEqual(mime["From"], "ceo@example.test"); self.assertIsNone(mime["Cc"]); self.assertIsNone(mime["Bcc"])
        self.assertEqual(mime["To"], "recipient@example.test")
        self.assertIn(result["id"], mime["Message-ID"])

    def test_attempted_draft_cannot_get_new_send_key(self):
        self.connected(); draft = self.draft(); self.data(self.send(draft))
        self.assertEqual(self.send(draft).status_code, 409)
        self.provider.send.assert_called_once()

    def test_key_cannot_be_reused_for_another_draft(self):
        self.connected(); key = uuid.uuid4(); self.data(self.send(self.draft(), key))
        self.assertEqual(self.send(self.draft(), key).status_code, 409)
        self.provider.send.assert_called_once()

    def test_timeout_is_uncertain_and_never_retried(self):
        self.connected(); draft = self.draft(); key = uuid.uuid4()
        self.provider.send.side_effect = ProviderError("timeout")
        self.assertEqual(self.data(self.send(draft, key))["state"], "uncertain")
        self.assertEqual(self.data(self.send(draft, key))["state"], "uncertain")
        self.provider.send.assert_called_once()

    def test_nonfinal_provider_reply_never_claims_sent(self):
        self.connected(); self.provider.send.return_value = {"status": "accepted"}
        self.assertEqual(self.data(self.send(self.draft()))["state"], "uncertain")

    def test_failed_provider_request_is_not_automatically_replayed(self):
        self.connected(); draft = self.draft(); key = uuid.uuid4()
        self.provider.send.side_effect = ProviderError("rejected", 400)
        self.assertEqual(self.data(self.send(draft, key))["state"], "failed")
        self.data(self.send(draft, key)); self.provider.send.assert_called_once()

    def test_daily_limit_includes_uncertain_sends(self):
        self.connected(); self.provider.send.side_effect = ProviderError("timeout")
        for _ in range(2): self.data(self.send(self.draft()))
        self.assertEqual(self.send(self.draft()).status_code, 400)
        self.assertEqual(self.provider.send.call_count, 2)

    def test_status_reports_remaining_allowance_and_disables_send_when_full(self):
        self.connected()
        for _ in range(2): self.data(self.send(self.draft()))
        status = self.data(self.get("mailbox-status/"))
        self.assertEqual(status["send_quota"]["used"], 2)
        self.assertEqual(status["send_quota"]["remaining"], 0)
        self.assertIsNotNone(status["send_quota"]["next_available_at"])
        self.assertFalse(status["send_enabled"])
        oldest = MailDelivery.objects.order_by("created_at").first()
        MailDelivery.objects.filter(pk=oldest.pk).update(created_at=timezone.now() - timedelta(hours=25))
        status = self.data(self.get("mailbox-status/"))
        self.assertEqual(status["send_quota"]["remaining"], 1)
        self.assertTrue(status["send_enabled"])
        self.assertIsNone(status["send_quota"]["next_available_at"])
        self.assertEqual(self.provider.send.call_count, 2)

    def test_send_history_returns_the_actual_recipient_for_each_draft(self):
        self.connected()
        with override_settings(AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT="true"):
            self.data(self.send(self.draft(to="first@example.test")))
            self.data(self.send(self.draft(to="second@example.test")))
        items = self.data(self.get("mail/deliveries/"))["items"]
        self.assertEqual([row["recipient"] for row in items], ["second@example.test", "first@example.test"])
        self.assertTrue(all(row["state"] == "sent" and row["message_id"] for row in items))
        self.assertEqual(self.data(self.get("mail/deliveries/", "sales_a"))["items"], [])

    def test_disconnect_does_not_guess_a_recipient_after_its_draft_is_erased(self):
        self.connected(); self.data(self.send(self.draft()))
        self.data(self.post("mail/disconnect/"))
        item = self.data(self.get("mail/deliveries/"))["items"][0]
        self.assertIsNone(item["recipient"])

    def test_reply_preserves_thread_and_headers(self):
        self.connected(); self.data(self.post("mail/sync/")); original = MailMessage.objects.get()
        draft = self.draft(reply_to_id=str(original.id))
        self.assertEqual(draft["to"], "sender@example.test"); self.assertEqual(draft["subject"], "Re: Synthetic enquiry")
        with override_settings(AUTOMATION_GMAIL_APPROVED_RECIPIENTS="sender@example.test"):
            self.data(self.send(draft))
        mime = message_from_bytes(self.provider.send.call_args.args[1])
        self.assertEqual(mime["In-Reply-To"], "<original@example.test>")
        self.assertEqual(self.provider.send.call_args.args[2], "thread123")

    def test_reconcile_finds_exact_sent_message_without_sending(self):
        self.connected(); self.provider.send.side_effect = ProviderError("timeout")
        result = self.data(self.send(self.draft())); delivery = MailDelivery.objects.get()
        self.provider.find_sent.return_value = {"messages": [{"id": "sent123"}]}
        self.provider.message.return_value = provider_message("sent123", sender="ceo@example.test", rfc_id=delivery.rfc_message_id, labels=["SENT"])
        result = self.data(self.post(f"mail/deliveries/{result['id']}/reconcile/"))
        self.assertEqual(result["state"], "sent"); self.assertEqual(result["message_id"], "sent123")
        self.provider.send.assert_called_once()

    def test_reconcile_no_match_remains_uncertain(self):
        self.connected(); self.provider.send.side_effect = ProviderError("timeout")
        result = self.data(self.send(self.draft()))
        result = self.data(self.post(f"mail/deliveries/{result['id']}/reconcile/"))
        self.assertEqual(result["state"], "uncertain"); self.provider.send.assert_called_once()

    def test_stale_send_blocks_resend_and_can_be_reconciled(self):
        box = self.connected(); draft = self.draft(); key = uuid.uuid4()
        delivery = MailDelivery.objects.create(mailbox=box, draft_id=draft["id"], idempotency_key=key, rfc_message_id="<stale@example.test>")
        MailDelivery.objects.filter(pk=delivery.pk).update(updated_at=timezone.now() - timedelta(minutes=6))
        rows = self.data(self.get("mail/deliveries/"))["items"]
        self.assertEqual(rows[0]["state"], "uncertain")
        self.assertEqual(self.data(self.send(draft, key))["state"], "uncertain")
        self.provider.send.assert_not_called()

    def test_processing_reservation_blocks_disconnect(self):
        box = self.connected(); draft = self.draft()
        MailDelivery.objects.create(mailbox=box, draft_id=draft["id"], idempotency_key=uuid.uuid4(), rfc_message_id="<busy@example.test>")
        self.assertEqual(self.post("mail/disconnect/").status_code, 409)

    def test_no_network_was_used(self):
        self.connected(); self.data(self.post("mail/sync/")); self.data(self.send(self.draft()))
        self.network.assert_not_called()
