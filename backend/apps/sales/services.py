"""Business rules for the prospect lifecycle.

Every function runs in ONE transaction, locks the rows it changes, and writes an audit row,
so a change and its log either both happen or neither. Views never change status/links directly.

Prospect (Lead) -> interactions + follow-ups -> confirmed booking (Deal) -> conversion
(creates or reuses a Customer, links lead + deal, marks the lead WON).
"""

from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.audit.services import log_action
from apps.core.exceptions import Conflict
from apps.customers.models import Customer
from apps.customers.selectors import find_duplicate_candidates
from apps.rbac.roles import Role

from .models import Deal, FollowUp, Lead, LeadStatusEvent, ProspectInteraction

SALES_ROLES = {Role.SALES.value}
CLOCK_SKEW = timedelta(minutes=5)

CUSTOMER_FIELDS = ("name", "email", "phone", "company_name", "gst_number", "address", "notes")


class DuplicateCandidates(Conflict):
    default_detail = "A customer that looks like this prospect already exists."
    default_code = "duplicate_candidates"


# --------------------------------------------------------------------------- helpers

def _require_sales(membership, message):
    if membership.role not in SALES_ROLES:
        raise PermissionDenied(message)


def _lead_locked(lead_id):
    lead = Lead.objects.select_for_update().filter(pk=lead_id).first()
    if lead is None:
        raise NotFound("Prospect not found.")
    return lead


def _deal_locked(deal_id):
    deal = Deal.objects.select_for_update().filter(pk=deal_id).first()
    if deal is None:
        raise NotFound("Booking not found.")
    return deal


def _check_lead_access(membership, lead):
    """Sales may work on prospects assigned to them, or not assigned to anyone yet."""
    if lead.assigned_to_id not in (None, membership.user_id):
        raise PermissionDenied("This prospect is assigned to another salesperson.")


def record_status_change(*, lead, from_status, to_status, actor, request=None, reason=""):
    """Append a LeadStatusEvent + audit row. Call inside the transaction that changed the status."""
    event = LeadStatusEvent.objects.create(
        organization_id=lead.organization_id,
        lead=lead,
        from_status=from_status or "",
        to_status=to_status,
        actor=actor,
        created_by=actor,
        reason=reason,
    )
    log_action(
        action="lead.status_changed", request=request, instance=lead, org_id=lead.organization_id, actor=actor,
        changes={"from_status": from_status or "", "to_status": to_status, "reason": reason},
    )
    return event


# ------------------------------------------------------------------ interactions / follow-ups

@transaction.atomic
def log_interaction(*, membership, lead_id, occurred_at, response, method="call", outcome="other",
                    notes="", next_followup_at=None, corrects_id=None, request=None):
    _require_sales(membership, "Only sales users can log prospect interactions.")
    lead = _lead_locked(lead_id)
    _check_lead_access(membership, lead)

    if occurred_at > timezone.now() + CLOCK_SKEW:
        raise ValidationError({"occurred_at": "An interaction cannot be in the future."})
    response = (response or "").strip()
    if not response:
        raise ValidationError({"response": "Record what the prospect said."})
    if next_followup_at is not None and next_followup_at <= occurred_at:
        raise ValidationError({"next_followup_at": "The follow-up must be after the interaction."})

    corrects = None
    if corrects_id:
        corrects = ProspectInteraction.objects.filter(pk=corrects_id, lead=lead).first()
        if corrects is None:
            raise ValidationError({"corrects": "That interaction does not belong to this prospect."})

    interaction = ProspectInteraction.objects.create(
        organization_id=lead.organization_id, created_by=membership.user, lead=lead, user=membership.user,
        occurred_at=occurred_at, method=method, response=response, outcome=outcome,
        notes=notes or "", corrects=corrects,
    )
    followup = None
    if next_followup_at is not None:
        followup = FollowUp.objects.create(
            organization_id=lead.organization_id, created_by=membership.user, lead=lead,
            assigned_to_id=lead.assigned_to_id or membership.user_id,
            due_at=next_followup_at, created_from=interaction,
        )
    log_action(
        action="lead.interaction_logged", request=request, instance=interaction, org_id=lead.organization_id,
        actor=membership.user,
        changes={"lead_id": str(lead.pk), "method": method, "outcome": outcome,
                 "followup_id": str(followup.pk) if followup else None},
    )
    return interaction, followup


@transaction.atomic
def complete_followup(*, membership, followup_id, interaction_id=None, request=None):
    _require_sales(membership, "Only sales users can complete follow-ups.")
    followup = FollowUp.objects.select_for_update().filter(pk=followup_id).first()
    if followup is None:
        raise NotFound("Follow-up not found.")
    if followup.assigned_to_id != membership.user_id:
        raise PermissionDenied("This follow-up is assigned to someone else.")
    if followup.status != FollowUp.Status.PENDING:
        raise Conflict(f"This follow-up is already {followup.status}.")

    interaction = None
    if interaction_id:
        interaction = ProspectInteraction.objects.filter(pk=interaction_id, lead_id=followup.lead_id).first()
        if interaction is None:
            raise ValidationError({"interaction": "That interaction does not belong to this prospect."})

    followup.status = FollowUp.Status.COMPLETED
    followup.completed_at = timezone.now()
    followup.completed_by = membership.user
    followup.completion_interaction = interaction
    followup.save(update_fields=["status", "completed_at", "completed_by", "completion_interaction", "updated_at"])
    log_action(
        action="followup.completed", request=request, instance=followup, org_id=followup.organization_id,
        actor=membership.user,
        changes={"lead_id": str(followup.lead_id), "interaction_id": str(interaction.pk) if interaction else None},
    )
    return followup


# --------------------------------------------------------------------------- bookings

@transaction.atomic
def confirm_deal(*, membership, deal_id, request=None):
    """DRAFT -> CONFIRMED. Repeating the call on a confirmed booking is a safe no-op."""
    _require_sales(membership, "Only sales users can confirm bookings.")
    deal = _deal_locked(deal_id)
    if deal.salesperson_id != membership.user_id:
        raise PermissionDenied("You can only confirm your own bookings.")
    if deal.status == Deal.Status.CONFIRMED:
        return deal
    if deal.customer_id is None and deal.lead_id is None:
        raise ValidationError({"deal": "A booking needs a prospect or a customer."})

    deal.status = Deal.Status.CONFIRMED
    deal.confirmed_at = timezone.now()
    deal.confirmed_by = membership.user
    deal.save(update_fields=["status", "confirmed_at", "confirmed_by", "updated_at"])
    log_action(
        action="deal.confirmed", request=request, instance=deal, org_id=deal.organization_id,
        actor=membership.user, changes={"total_value": str(deal.total_value), "lead_id": str(deal.lead_id or "")},
    )
    return deal


# -------------------------------------------------------------------------- conversion

def _result(lead, deal, customer, *, created, already):
    return {
        "lead": lead, "deal": deal, "customer": customer,
        "customer_created": created, "already_converted": already,
    }


@transaction.atomic
def convert_lead(*, membership, lead_id, deal_id, customer_id=None, customer_data=None,
                 allow_duplicate=False, request=None):
    """Turn a prospect with a CONFIRMED booking into (or link it to) a customer.

    Atomic and replay-safe: calling it again with the same data returns the same customer and
    writes nothing. Links that disagree with each other raise 409 instead of being overwritten.
    """
    _require_sales(membership, "Only sales users can convert prospects.")
    lead = _lead_locked(lead_id)
    deal = _deal_locked(deal_id)
    _check_lead_access(membership, lead)
    if deal.salesperson_id != membership.user_id:
        raise PermissionDenied("You can only convert using your own booking.")
    if deal.lead_id != lead.pk:
        raise ValidationError({"deal": "This booking belongs to a different prospect."})
    if deal.status != Deal.Status.CONFIRMED:
        raise ValidationError({"deal": "Confirm the booking before converting the prospect."})

    requested = None
    if customer_id:
        requested = Customer.objects.filter(pk=customer_id).first()  # tenant-scoped manager
        if requested is None:
            raise ValidationError({"customer": "Customer not found in your organization."})

    # Work out which customer this must be, and refuse links that contradict each other.
    customer = lead.customer
    if deal.customer_id is not None:
        if customer is not None and deal.customer_id != customer.pk:
            raise Conflict("The prospect and the booking are linked to different customers.")
        customer = customer or deal.customer
    if requested is not None:
        if customer is not None and requested.pk != customer.pk:
            raise Conflict("The prospect is already linked to a different customer.")
        customer = requested

    created = False
    if customer is None:
        payload = {f: getattr(lead, f, "") for f in ("name", "email", "phone")}
        for f in CUSTOMER_FIELDS:
            if customer_data and customer_data.get(f) not in (None, ""):
                payload[f] = customer_data[f]
        if not allow_duplicate:
            candidates = find_duplicate_candidates(
                email=payload.get("email", ""), phone=payload.get("phone", ""), name=payload.get("name", "")
            )
            if any(c["strength"] == "strong" for c in candidates):
                raise DuplicateCandidates(extra={"candidates": candidates})
        customer = Customer.objects.create(
            organization_id=lead.organization_id, created_by=membership.user, **payload
        )
        created = True

    if (lead.converted_at is not None and lead.customer_id == customer.pk
            and deal.customer_id == customer.pk):
        return _result(lead, deal, customer, created=False, already=True)  # replay: write nothing

    now = timezone.now()
    previous_status = lead.status
    deal.customer = customer
    deal.save(update_fields=["customer", "updated_at"])
    lead.customer = customer
    if lead.converted_at is None:
        lead.converted_at, lead.converted_by, lead.converted_deal = now, membership.user, deal
    lead.status = Lead.Status.WON
    lead.save(update_fields=["customer", "converted_at", "converted_by", "converted_deal", "status", "updated_at"])
    if previous_status != Lead.Status.WON:
        record_status_change(lead=lead, from_status=previous_status, to_status=Lead.Status.WON,
                             actor=membership.user, request=request, reason="Converted to customer")
    log_action(
        action="lead.converted", request=request, instance=lead, org_id=lead.organization_id,
        actor=membership.user,
        changes={"customer_id": str(customer.pk), "deal_id": str(deal.pk), "customer_created": created},
    )
    return _result(lead, deal, customer, created=created, already=False)
