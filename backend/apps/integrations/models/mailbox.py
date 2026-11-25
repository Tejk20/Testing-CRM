"""Automation-owned mailbox metadata; sensitive payloads are encrypted by services."""
from django.conf import settings
from django.db import models

from apps.core.models import TimeStampedModel


class AutomationMailbox(TimeStampedModel):
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    status = models.CharField(max_length=20, default="disconnected")
    identity_ciphertext = models.TextField(blank=True)
    tokens_ciphertext = models.TextField(blank=True)
    history_id = models.CharField(max_length=128, blank=True)
    generation = models.PositiveIntegerField(default=0)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    sync_until = models.DateTimeField(null=True, blank=True)
    refresh_until = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "user"], name="automation_mailbox_owner")]


class MailOAuthAttempt(TimeStampedModel):
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    state_digest = models.CharField(max_length=64, unique=True)
    verifier_ciphertext = models.TextField()
    expires_at = models.DateTimeField()
    consumed_at = models.DateTimeField(null=True, blank=True)


class MailMessage(TimeStampedModel):
    mailbox = models.ForeignKey(AutomationMailbox, on_delete=models.CASCADE, related_name="messages")
    provider_id = models.CharField(max_length=256)
    thread_id = models.CharField(max_length=256)
    payload_ciphertext = models.TextField()
    labels = models.JSONField(default=list)
    received_at = models.DateTimeField()
    deleted = models.BooleanField(default=False)
    in_inbox = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["mailbox", "provider_id"], name="automation_mail_message")]
        indexes = [models.Index(fields=["mailbox", "received_at"])]


class MailDraft(TimeStampedModel):
    mailbox = models.ForeignKey(AutomationMailbox, on_delete=models.CASCADE, related_name="drafts")
    payload_ciphertext = models.TextField()
    reply_to = models.ForeignKey(MailMessage, null=True, blank=True, on_delete=models.SET_NULL)
    is_reply = models.BooleanField(default=False)


class MailDelivery(TimeStampedModel):
    mailbox = models.ForeignKey(AutomationMailbox, on_delete=models.PROTECT, related_name="deliveries")
    draft = models.OneToOneField(MailDraft, null=True, on_delete=models.SET_NULL, related_name="delivery")
    idempotency_key = models.UUIDField()
    state = models.CharField(max_length=16, default="processing")
    message_id = models.CharField(max_length=256, blank=True)
    thread_id = models.CharField(max_length=256, blank=True)
    rfc_message_id = models.CharField(max_length=320)
    error_code = models.CharField(max_length=80, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["mailbox", "idempotency_key"], name="automation_mail_send_key")]
