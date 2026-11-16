"""Prospect lifecycle records: interactions, follow-up tasks, status history."""

from django.conf import settings
from django.db import models

from apps.core.models import TenantModel


class ProspectInteraction(TenantModel):
    """One call / visit / message with a prospect. APPEND-ONLY: never edited or deleted.

    To fix a mistake, add a new interaction with `corrects` pointing at the old one.
    """

    class Method(models.TextChoices):
        CALL = "call", "Call"
        WHATSAPP = "whatsapp", "WhatsApp"
        EMAIL = "email", "Email"
        MEETING = "meeting", "Meeting"
        VISIT = "visit", "Visit"
        OTHER = "other", "Other"

    class Outcome(models.TextChoices):
        INTERESTED = "interested", "Interested"
        NEEDS_FOLLOWUP = "needs_followup", "Needs follow-up"
        NO_ANSWER = "no_answer", "No answer"
        NOT_INTERESTED = "not_interested", "Not interested"
        BOOKED = "booked", "Booked"
        OTHER = "other", "Other"

    lead = models.ForeignKey("sales.Lead", on_delete=models.PROTECT, related_name="interactions")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    occurred_at = models.DateTimeField()
    method = models.CharField(max_length=20, choices=Method.choices, default=Method.CALL)
    response = models.TextField()  # what the prospect said - required
    outcome = models.CharField(max_length=20, choices=Outcome.choices, default=Outcome.OTHER)
    notes = models.TextField(blank=True)
    corrects = models.ForeignKey("self", null=True, blank=True, on_delete=models.PROTECT, related_name="corrections")

    class Meta:
        app_label = "sales"
        ordering = ["-occurred_at", "-created_at", "-id"]
        indexes = [models.Index(fields=["lead", "-occurred_at"])]


class FollowUp(TenantModel):
    """A scheduled task: 'call this prospect again on <due_at>'."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    lead = models.ForeignKey("sales.Lead", on_delete=models.PROTECT, related_name="followups")
    assigned_to = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    due_at = models.DateTimeField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    # The interaction that created this task, and the one that completed it.
    created_from = models.ForeignKey(
        ProspectInteraction, null=True, blank=True, on_delete=models.SET_NULL, related_name="scheduled_followups"
    )
    completed_at = models.DateTimeField(null=True, blank=True)
    completed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    completion_interaction = models.ForeignKey(
        ProspectInteraction, null=True, blank=True, on_delete=models.SET_NULL, related_name="completed_followups"
    )

    class Meta:
        app_label = "sales"
        ordering = ["due_at", "id"]
        indexes = [
            models.Index(fields=["organization", "status", "due_at"]),
            models.Index(fields=["organization", "assigned_to", "status"]),
        ]


class LeadStatusEvent(TenantModel):
    """Immutable history of status changes (new -> contacted -> ...)."""

    lead = models.ForeignKey("sales.Lead", on_delete=models.PROTECT, related_name="status_events")
    from_status = models.CharField(max_length=20, blank=True)
    to_status = models.CharField(max_length=20)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    reason = models.CharField(max_length=300, blank=True)

    class Meta:
        app_label = "sales"
        ordering = ["created_at", "id"]
        indexes = [models.Index(fields=["lead", "created_at"])]
