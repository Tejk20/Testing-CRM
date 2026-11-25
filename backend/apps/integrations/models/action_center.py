"""Automation work projections and internal notifications; business records remain authoritative."""
from django.conf import settings
from django.db import models
from apps.core.models import TimeStampedModel


class AutomationAction(TimeStampedModel):
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT)
    source_key = models.CharField(max_length=100)
    source_id = models.UUIDField(null=True)
    prospect_id = models.UUIDField(null=True)
    title = models.CharField(max_length=240)
    details = models.TextField(blank=True)
    department = models.CharField(max_length=20)
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    due_at = models.DateTimeField()
    state = models.CharField(max_length=12, default="open")
    close_reason = models.CharField(max_length=40, blank=True)
    escalated_at = models.DateTimeField(null=True)
    cycle = models.PositiveIntegerField(default=1)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["organization", "source_key"], name="automation_action_source")]
        indexes = [models.Index(fields=["organization", "state", "due_at"])]


class AutomationActionEvent(TimeStampedModel):
    task = models.ForeignKey(AutomationAction, on_delete=models.CASCADE, related_name="events")
    version = models.PositiveIntegerField()
    code = models.CharField(max_length=40)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["task", "version"], name="automation_action_event_version")]


class AutomationNotice(TimeStampedModel):
    task = models.ForeignKey(AutomationAction, on_delete=models.CASCADE, related_name="notices")
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    key = models.CharField(max_length=120)
    kind = models.CharField(max_length=30)
    read_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["task", "recipient", "key"], name="automation_notice_once")]


class AutomationActionRun(TimeStampedModel):
    organization = models.OneToOneField("organizations.Organization", on_delete=models.CASCADE)
    lease_until = models.DateTimeField(null=True)
    last_run_at = models.DateTimeField(null=True)
