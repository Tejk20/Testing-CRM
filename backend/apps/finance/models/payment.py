from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q

from apps.core.models import TenantModel


class DealPayment(TenantModel):
    class Mode(models.TextChoices):
        CASH = "CASH", "Cash"
        UPI = "UPI", "UPI"
        ONLINE = "ONLINE", "Online"

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PENDING = "PENDING_ACCOUNTS_VERIFICATION", "Pending Accounts Verification"
        VERIFIED = "VERIFIED", "Verified"
        APPROVED = "APPROVED", "Approved"
        REJECTED = "REJECTED", "Rejected"

    deal = models.ForeignKey(
        "sales.Deal", on_delete=models.PROTECT, related_name="payments"
    )
    amount = models.DecimalField(
        max_digits=14, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    payment_mode = models.CharField(max_length=10, choices=Mode.choices)
    reference_number = models.CharField(max_length=100, blank=True)
    received_on = models.DateField()
    notes = models.TextField(blank=True)

    status = models.CharField(
        max_length=40, choices=Status.choices, default=Status.DRAFT, db_index=True
    )

    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.PROTECT, related_name="payments_submitted",
    )
    submitted_at = models.DateTimeField(null=True, blank=True)

    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.PROTECT, related_name="payments_verified",
    )
    verified_at = models.DateTimeField(null=True, blank=True)

    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.PROTECT, related_name="payments_approved",
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    rejected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.PROTECT, related_name="payments_rejected",
    )
    rejected_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["organization", "status"]),
            models.Index(fields=["deal", "status"]),
        ]
        constraints = [
            models.CheckConstraint(
                condition=Q(amount__gt=0), name="dealpayment_amount_positive"
            ),
            # UPI / Online must carry a transaction reference
            models.CheckConstraint(
                condition=Q(payment_mode="CASH") | ~Q(reference_number=""),
                name="dealpayment_ref_required_for_upi_online",
            ),
            # Same reference cannot be used twice in one organization
            # (rejected entries are excluded so Sales can re-enter a corrected one)
            models.UniqueConstraint(
                fields=["organization", "reference_number"],
                condition=~Q(reference_number="") & ~Q(status="REJECTED"),
                name="dealpayment_unique_reference_per_org",
            ),
        ]

    def __str__(self):
        return f"{self.deal_id} | {self.amount} | {self.status}"

    @property
    def is_invoice_eligible(self):
        # Only approved payments can move to invoice preparation.
        return self.status == self.Status.APPROVED