import secrets

from django.db import models
from django.utils import timezone

from apps.core.models import TimeStampedModel


def _license_key():
    return "SNL-" + "-".join(secrets.token_hex(2).upper() for _ in range(4))


class Plan(TimeStampedModel):
    """A sellable package: which modules, how many seats, what price."""

    code = models.SlugField(unique=True)  # trial, starter, business, enterprise
    name = models.CharField(max_length=100)
    price_monthly = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    price_yearly = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    max_seats = models.PositiveIntegerField(default=3)
    modules = models.JSONField(default=list)  # ["crm", "finance", "analytics", ...]
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class License(TimeStampedModel):
    """Entitlement of ONE organization. Tally-style: validity + update entitlement are separate."""

    class Status(models.TextChoices):
        TRIAL = "trial", "Trial"
        ACTIVE = "active", "Active"
        EXPIRED = "expired", "Expired"
        SUSPENDED = "suspended", "Suspended"
        CANCELLED = "cancelled", "Cancelled"

    organization = models.OneToOneField("organizations.Organization", on_delete=models.CASCADE, related_name="license")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="licenses")
    license_key = models.CharField(max_length=40, unique=True, default=_license_key)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.TRIAL)
    seats = models.PositiveIntegerField(default=3)
    starts_on = models.DateField()
    valid_until = models.DateField()  # right to USE the product
    updates_until = models.DateField(null=True, blank=True)  # right to get NEW VERSIONS (renewal-governed)
    max_version = models.CharField(max_length=20, blank=True)  # highest version entitled, e.g. "1.x"

    @property
    def is_valid(self):
        return self.status in (self.Status.TRIAL, self.Status.ACTIVE) and self.valid_until >= timezone.localdate()

    def __str__(self):
        return f"{self.organization} - {self.plan.code} ({self.status})"
