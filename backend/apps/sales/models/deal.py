from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import TenantModel


class Deal(TenantModel):
    """The Sales booking. May exist for a prospect BEFORE the customer record does."""

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        CONFIRMED = "CONFIRMED", "Confirmed"

    customer = models.ForeignKey(
        "customers.Customer", null=True, blank=True, on_delete=models.PROTECT, related_name="deals"
    )
    lead = models.ForeignKey(
        "sales.Lead", null=True, blank=True, on_delete=models.PROTECT, related_name="deals"
    )
    salesperson = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="deals"
    )
    title = models.CharField(max_length=255)
    total_value = models.DecimalField(
        max_digits=14, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    deal_date = models.DateField()
    notes = models.TextField(blank=True)
    # Reminder planning (automation) needs to know when the balance is due.
    payment_due_date = models.DateField(null=True, blank=True)

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT, db_index=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["organization", "salesperson"]),
            models.Index(fields=["organization", "status"]),
        ]
        constraints = [
            # A booking must belong to a prospect or a customer (or both).
            models.CheckConstraint(
                condition=Q(customer__isnull=False) | Q(lead__isnull=False),
                name="deal_has_customer_or_lead",
            ),
        ]

    def __str__(self):
        return f"{self.title} ({self.customer or self.lead})"
