"""Predeployment marketing configuration and uploaded audit evidence only."""
from django.conf import settings
from django.db import models
from apps.core.models import TimeStampedModel


class MarketingSiteSettings(TimeStampedModel):
    organization = models.OneToOneField("organizations.Organization", on_delete=models.PROTECT)
    website_url = models.URLField(max_length=2048)
    ga4_property_id = models.CharField(max_length=32, blank=True)
    search_console_property = models.CharField(max_length=2048, blank=True)
    version = models.PositiveIntegerField(default=1)


class MarketingAuditImport(TimeStampedModel):
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT)
    imported_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    website_host = models.CharField(max_length=253)
    content_digest = models.CharField(max_length=64)
    summary = models.JSONField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "website_host", "content_digest"], name="marketing_audit_import_once")]
