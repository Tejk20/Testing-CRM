"""Business rules for the Sales -> Accounts payment workflow.

Every state change goes through this module. Views must NEVER set `status`
directly. Each function runs in one transaction, locks the rows it touches,
and writes an audit row, so a change and its log either both happen or neither.

Flow:
  DRAFT -> PENDING_ACCOUNTS_VERIFICATION -> VERIFIED -> APPROVED
                 \\______ REJECTED <______/      (REJECTED -> resubmit -> PENDING)
"""

from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.audit.services import log_action
from apps.rbac.roles import Role
from apps.sales.models import Deal

from .models import DealPayment
from .selectors import committed_total

Status = DealPayment.Status
Mode = DealPayment.Mode

# Who may do what. Admin/CEO are read-only in this workflow.
SALES_ROLES = {Role.SALES.value}
ACCOUNTS_ROLES = {Role.ACCOUNTS.value}

# Maker-checker: the person who approves must differ from the person who verified.
# Set to False if an organization has only ONE accounts user.
REQUIRE_DIFFERENT_APPROVER = True

ALLOWED_TRANSITIONS = {
    (Status.DRAFT.value, Status.PENDING.value),      # submit
    (Status.REJECTED.value, Status.PENDING.value),   # resubmit after correction
    (Status.PENDING.value, Status.VERIFIED.value),   # verify
    (Status.PENDING.value, Status.REJECTED.value),   # reject at verification
    (Status.VERIFIED.value, Status.APPROVED.value),  # approve
    (Status.VERIFIED.value, Status.REJECTED.value),  # reject at approval
}

EDITABLE_STATUSES = {Status.DRAFT.value, Status.REJECTED.value}
EDITABLE_FIELDS = {"amount", "payment_mode", "reference_number", "received_on", "notes"}


# --------------------------------------------------------------------------- helpers

def _val(x):
    return x.value if hasattr(x, "value") else x


def _require_role(membership, allowed, message):
    if membership.role not in allowed:
        raise PermissionDenied(message)


def _check_deal_access(membership, deal):
    if deal.salesperson_id != membership.user_id:
        raise PermissionDenied("You can only work on payments for your own deals.")


def _require_customer_linked(deal):
    """A booking made before the customer exists cannot take money yet."""
    if deal.customer_id is None:
        raise ValidationError(
            {"deal": "Link this booking to a customer (convert the prospect) before recording payments."}
        )


def _get_deal_locked(deal_id):
    deal = Deal.objects.select_for_update().filter(pk=deal_id).first()
    if deal is None:
        raise NotFound("Deal not found.")
    return deal


def _get_payment_locked(payment_id):
    payment = DealPayment.objects.select_for_update().filter(pk=payment_id).first()
    if payment is None:
        raise NotFound("Payment not found.")
    return payment


def _assert_transition(payment, to_status):
    current = _val(payment.status)
    if (current, to_status.value) not in ALLOWED_TRANSITIONS:
        raise ValidationError(
            {"status": f"A payment cannot move from {current} to {to_status.value}."}
        )


def _clean_amount(amount):
    try:
        amount = Decimal(str(amount))
    except (InvalidOperation, ValueError):
        raise ValidationError({"amount": "Enter a valid amount."})
    if amount <= 0:
        raise ValidationError({"amount": "Amount must be greater than zero."})
    return amount.quantize(Decimal("0.01"))


def _clean_reference(mode, reference):
    if _val(mode) not in Mode.values:
        raise ValidationError({"payment_mode": "Choose Cash, UPI or Online."})
    if _val(mode) == Mode.CASH.value:
        return ""
    reference = (reference or "").strip().upper()  # upper-case so duplicates match
    if not reference:
        raise ValidationError(
            {"reference_number": "A transaction reference is required for UPI/Online."}
        )
    return reference


def _assert_unique_reference(reference, exclude_id=None):
    if not reference:
        return
    qs = DealPayment.objects.filter(reference_number=reference).exclude(status=Status.REJECTED)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)
    if qs.exists():
        raise ValidationError(
            {"reference_number": "This transaction reference has already been used."}
        )


def _assert_fits(deal, amount, exclude_id=None):
    """The amount must not exceed what is still outstanding on the deal."""
    remaining = deal.total_value - committed_total(deal, exclude_id=exclude_id)
    if amount > remaining:
        raise ValidationError(
            {"amount": f"Amount exceeds the outstanding balance of {remaining}."}
        )


def _log(payment, membership, action, from_status="", remarks="", metadata=None, request=None):
    changes = {
        "from_status": _val(from_status),
        "to_status": _val(payment.status),
        "amount": str(payment.amount),
        "deal_id": str(payment.deal_id),
    }
    if remarks:
        changes["remarks"] = remarks
    if metadata:
        changes.update(metadata)
    log_action(
        action=action,
        request=request,              # adds ip address, user agent and request id
        instance=payment,             # fills resource_type="dealpayment", resource_id=<uuid>
        org_id=payment.organization_id,
        actor=membership.user,
        changes=changes,
    )


# ------------------------------------------------------------------- Sales actions

@transaction.atomic
def create_payment(*, membership, deal_id, amount, payment_mode, received_on,
                   reference_number="", notes="", request=None):
    """Sales records a payment against a deal. Saved as DRAFT (not yet visible to Accounts)."""
    _require_role(membership, SALES_ROLES, "Only sales users can record payments.")
    deal = _get_deal_locked(deal_id)
    _check_deal_access(membership, deal)
    _require_customer_linked(deal)

    amount = _clean_amount(amount)
    reference = _clean_reference(payment_mode, reference_number)
    _assert_unique_reference(reference)
    _assert_fits(deal, amount)

    payment = DealPayment.objects.create(
        organization_id=membership.organization_id,
        deal=deal,
        amount=amount,
        payment_mode=payment_mode,
        reference_number=reference,
        received_on=received_on,
        notes=notes,
        status=Status.DRAFT,
        created_by=membership.user,
    )
    _log(payment, membership, "payment.created", request=request)
    return payment


@transaction.atomic
def update_payment(*, membership, payment_id, request=None, **changes):
    """Edit a payment. Only allowed while it is DRAFT or REJECTED."""
    _require_role(membership, SALES_ROLES, "Only sales users can edit payments.")
    payment = _get_payment_locked(payment_id)
    deal = _get_deal_locked(payment.deal_id)
    _check_deal_access(membership, deal)
    _require_customer_linked(deal)

    if _val(payment.status) not in EDITABLE_STATUSES:
        raise ValidationError({"status": "Only draft or rejected payments can be edited."})
    unknown = set(changes) - EDITABLE_FIELDS
    if unknown:
        raise ValidationError({"fields": f"Cannot edit: {', '.join(sorted(unknown))}."})

    before = {f: str(getattr(payment, f)) for f in changes}
    for field, value in changes.items():
        setattr(payment, field, value)

    payment.amount = _clean_amount(payment.amount)
    payment.reference_number = _clean_reference(payment.payment_mode, payment.reference_number)
    _assert_unique_reference(payment.reference_number, exclude_id=payment.pk)
    _assert_fits(deal, payment.amount, exclude_id=payment.pk)
    payment.save()

    _log(
        payment, membership, "payment.updated", from_status=payment.status, request=request,
        metadata={"fields": {f: {"from": before[f], "to": str(getattr(payment, f))} for f in changes}},
    )
    return payment


@transaction.atomic
def submit_payment(*, membership, payment_id, request=None):
    """DRAFT (or corrected REJECTED) -> PENDING_ACCOUNTS_VERIFICATION."""
    _require_role(membership, SALES_ROLES, "Only sales users can submit payments.")
    payment = _get_payment_locked(payment_id)
    deal = _get_deal_locked(payment.deal_id)
    _check_deal_access(membership, deal)
    _require_customer_linked(deal)
    _assert_transition(payment, Status.PENDING)

    # Re-check at submit time: the balance may have changed since the draft was saved.
    _assert_unique_reference(payment.reference_number, exclude_id=payment.pk)
    _assert_fits(deal, payment.amount, exclude_id=payment.pk)

    from_status = payment.status
    payment.status = Status.PENDING
    payment.submitted_by = membership.user
    payment.submitted_at = timezone.now()
    # Clear the old rejection from the live record (the audit log keeps the history).
    payment.rejected_by = None
    payment.rejected_at = None
    payment.rejection_reason = ""
    payment.save(update_fields=[
        "status", "submitted_by", "submitted_at",
        "rejected_by", "rejected_at", "rejection_reason", "updated_at",
    ])
    _log(payment, membership, "payment.submitted", from_status=from_status, request=request)
    return payment


# ---------------------------------------------------------------- Accounts actions

@transaction.atomic
def verify_payment(*, membership, payment_id, remarks="", request=None):
    """PENDING -> VERIFIED: Accounts confirms the money really arrived."""
    _require_role(membership, ACCOUNTS_ROLES, "Only accounts users can verify payments.")
    payment = _get_payment_locked(payment_id)
    _assert_transition(payment, Status.VERIFIED)

    if membership.user_id in (payment.created_by_id, payment.submitted_by_id):
        raise PermissionDenied("You cannot verify a payment you recorded or submitted.")

    from_status = payment.status
    payment.status = Status.VERIFIED
    payment.verified_by = membership.user
    payment.verified_at = timezone.now()
    payment.save(update_fields=["status", "verified_by", "verified_at", "updated_at"])
    _log(payment, membership, "payment.verified", from_status=from_status,
         remarks=remarks, request=request)
    return payment


@transaction.atomic
def approve_payment(*, membership, payment_id, remarks="", request=None):
    """VERIFIED -> APPROVED: now eligible for invoice preparation. A separate step on purpose."""
    _require_role(membership, ACCOUNTS_ROLES, "Only accounts users can approve payments.")
    payment = _get_payment_locked(payment_id)
    _assert_transition(payment, Status.APPROVED)

    if membership.user_id in (payment.created_by_id, payment.submitted_by_id):
        raise PermissionDenied("You cannot approve a payment you recorded or submitted.")
    if REQUIRE_DIFFERENT_APPROVER and payment.verified_by_id == membership.user_id:
        raise PermissionDenied("Approval must be done by a different user than the verifier.")

    from_status = payment.status
    payment.status = Status.APPROVED
    payment.approved_by = membership.user
    payment.approved_at = timezone.now()
    payment.save(update_fields=["status", "approved_by", "approved_at", "updated_at"])
    _log(payment, membership, "payment.approved", from_status=from_status,
         remarks=remarks, request=request)
    return payment


@transaction.atomic
def reject_payment(*, membership, payment_id, reason, request=None):
    """PENDING or VERIFIED -> REJECTED. A reason is mandatory."""
    _require_role(membership, ACCOUNTS_ROLES, "Only accounts users can reject payments.")
    reason = (reason or "").strip()
    if not reason:
        raise ValidationError({"reason": "A rejection reason is required."})

    payment = _get_payment_locked(payment_id)
    _assert_transition(payment, Status.REJECTED)

    # Same maker-checker rule as verify/approve: Accounts cannot reject their own submission
    # (e.g. a former Sales user later promoted to Accounts).
    if membership.user_id in (payment.created_by_id, payment.submitted_by_id):
        raise PermissionDenied("You cannot reject a payment you recorded or submitted.")

    from_status = payment.status
    payment.status = Status.REJECTED
    payment.rejected_by = membership.user
    payment.rejected_at = timezone.now()
    payment.rejection_reason = reason
    # A rejected payment must not keep looking verified.
    payment.verified_by = None
    payment.verified_at = None
    payment.save(update_fields=[
        "status", "rejected_by", "rejected_at", "rejection_reason",
        "verified_by", "verified_at", "updated_at",
    ])
    _log(payment, membership, "payment.rejected", from_status=from_status,
         remarks=reason, request=request)
    return payment