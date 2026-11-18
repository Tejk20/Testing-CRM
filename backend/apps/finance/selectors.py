from decimal import Decimal

from django.db.models import Sum

from apps.audit.models import AuditLog
from apps.rbac.roles import Role

from .models import DealPayment

# Statuses whose amount counts against a deal's balance.
COUNTS_AGAINST_DEAL = (
    DealPayment.Status.PENDING,
    DealPayment.Status.VERIFIED,
    DealPayment.Status.APPROVED,
)


def payments_visible_to(membership):
    """Payments this user may see. Anything else behaves as 'not found'."""
    qs = DealPayment.objects.select_related("deal", "deal__customer")
    if membership.role == Role.SALES.value:
        return qs.filter(deal__salesperson_id=membership.user_id)
    if membership.role in (Role.ACCOUNTS.value, Role.ADMIN.value, Role.CEO.value):
        return qs.exclude(status=DealPayment.Status.DRAFT)  # drafts stay private to Sales
    return qs.none()


def committed_total(deal, exclude_id=None):
    """Sum of pending + verified + approved payments on a deal."""
    qs = DealPayment.objects.filter(deal=deal, status__in=COUNTS_AGAINST_DEAL)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    return qs.aggregate(total=Sum("amount"))["total"] or Decimal("0")


def payment_history(payment):
    """Audit trail of one payment, oldest first."""
    return (
        AuditLog.objects.filter(
            organization_id=payment.organization_id,
            resource_type="dealpayment",
            resource_id=str(payment.pk),
        )
        .select_related("actor")
        .order_by("created_at")
    )