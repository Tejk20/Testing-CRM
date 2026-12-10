from django.db import models

from apps.core.models import TimeStampedModel


class WhatsAppSender(TimeStampedModel):
    organization = models.OneToOneField("organizations.Organization", on_delete=models.PROTECT)
    phone_number_id = models.CharField(max_length=32)
    encrypted_token = models.TextField()


class WhatsAppCampaignGrant(TimeStampedModel):
    sender = models.ForeignKey(WhatsAppSender, on_delete=models.CASCADE)
    issued_by = models.ForeignKey("organizations.Membership", on_delete=models.CASCADE)
    secret_digest = models.CharField(max_length=64, unique=True)
    sender_version = models.DateTimeField()
    claimed_at = models.DateTimeField(null=True)
    results = models.JSONField(default=list)
