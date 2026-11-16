import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from .tenancy import get_current_org_id


class TimeStampedModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class TenantManager(models.Manager):
    """Fail-closed manager: only returns rows of the current org, never soft-deleted rows.

    With no tenant context it returns NOTHING instead of everything.
    """

    def get_queryset(self):
        qs = super().get_queryset().filter(deleted_at__isnull=True)
        org_id = get_current_org_id()
        if org_id is None:
            return qs.none()
        return qs.filter(organization_id=org_id)


class TenantModel(TimeStampedModel):
    """Base class for EVERY business table. Gives org isolation, soft delete, ownership."""

    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    deleted_at = models.DateTimeField(null=True, blank=True)

    # all_objects is declared first so it is the default manager (used by Django admin).
    all_objects = models.Manager()
    objects = TenantManager()

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if self.organization_id is None:
            org_id = get_current_org_id()
            if org_id is None:
                raise ValueError("No organization in context; refusing to save a tenant row.")
            self.organization_id = org_id
        super().save(*args, **kwargs)

    def soft_delete(self):
        self.deleted_at = timezone.now()
        self.save(update_fields=["deleted_at", "updated_at"])
