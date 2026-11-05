from django.conf import settings
from django.db import models

from apps.core.models import TimeStampedModel
from apps.rbac.roles import Role


class Organization(TimeStampedModel):
    """A tenant = one customer business of Snatcho."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        SUSPENDED = "suspended", "Suspended"

    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=80, unique=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    country = models.CharField(max_length=2, default="IN")
    currency = models.CharField(max_length=3, default="INR")
    timezone = models.CharField(max_length=50, default="Asia/Kolkata")

    def __str__(self):
        return self.name


class Membership(TimeStampedModel):
    """User <-> Organization link carrying the role. One user can belong to many orgs."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="memberships")
    organization = models.ForeignKey(Organization, on_delete=models.CASCADE, related_name="memberships")
    role = models.CharField(max_length=20, choices=Role.choices)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "organization"], name="uniq_user_org_membership")]

    def __str__(self):
        return f"{self.user} @ {self.organization} ({self.role})"
