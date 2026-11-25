"""Read-only role workspaces and deterministic drafts; never business writes or sends."""
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError

from apps.core.tenancy import get_current_org_id
from apps.customers.models import Customer
from apps.finance.models import DealPayment
from apps.finance.selectors import payments_visible_to
from apps.organizations.models import Membership, Organization
from apps.rbac.policy import has_permission
from apps.rbac.roles import Role
from apps.sales.models import Deal, FollowUp, Lead
from apps.sales.selectors import deals_visible_to

from .templates import TEMPLATES, render_draft


def verified_membership(membership):
    """Recheck service entry as well as JWT auth. Never establish a browser-chosen tenant."""
    member = Membership.objects.select_related("organization", "user").filter(
        pk=membership.pk, user_id=membership.user_id, organization_id=membership.organization_id,
        is_active=True, user__is_active=True, organization__status=Organization.Status.ACTIVE,
    ).first()
    if member is None or member.role not in Role.values:
        raise PermissionDenied("An active organization membership is required.")
    if str(get_current_org_id()) != str(member.organization_id):
        raise PermissionDenied("The authenticated tenant context is required.")
    try:
        license = member.organization.license
    except ObjectDoesNotExist:
        raise PermissionDenied("An active automation license is required.") from None
    if not license.is_valid or "automation" not in license.plan.modules:
        raise PermissionDenied("An active automation license is required.")
    return member


def can_read(member, resource, module="crm"):
    return module in member.organization.license.plan.modules and has_permission(member.role, resource, "read")


def organization_zone(zone_name):
    try:
        return ZoneInfo(zone_name)
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        raise ValidationError("The organization needs a valid IANA timezone.") from None


def day_window(now, zone_name):
    if timezone.is_naive(now):
        raise ValidationError("Current time must be timezone-aware.")
    zone = organization_zone(zone_name)
    today = now.astimezone(zone).date()
    start = datetime.combine(today, time.min, tzinfo=zone).astimezone(UTC)
    end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=zone).astimezone(UTC)
    return start, end


def followups_for(member):
    rows = FollowUp.objects.select_related("lead", "assigned_to").filter(
        organization_id=member.organization_id, lead__organization_id=member.organization_id,
        lead__deleted_at__isnull=True,
    )
    if member.role == Role.SALES:
        rows = rows.filter(assigned_to_id=member.user_id)
    return rows


def leads_for(member):
    rows = Lead.objects.filter(organization_id=member.organization_id)
    if member.role == Role.SALES:
        rows = rows.filter(assigned_to_id=member.user_id)
    return rows


def workspace(membership, *, limit=20, now=None):
    member = verified_membership(membership)
    if type(limit) is not int or not 1 <= limit <= 100:
        raise ValidationError({"limit": "Choose a value between 1 and 100."})
    now = now or timezone.now()
    start, end = day_window(now, member.organization.timezone)
    sections = {}
    if can_read(member, "leads"):
        pending = followups_for(member).filter(status=FollowUp.Status.PENDING)
        sections["followups"] = {
            "available": True, "pending": pending.count(),
            "overdue": pending.filter(due_at__lt=now).count(),
            "due_today": pending.filter(due_at__gte=start, due_at__lt=end).count(),
            "assigned_to_me": pending.filter(assigned_to_id=member.user_id).count(),
            "items": [
                {"id": str(row.id), "record_type": "followup", "lead_id": str(row.lead_id),
                 "contact_name": row.lead.name, "assigned_to_id": str(row.assigned_to_id),
                 "due_at": row.due_at, "overdue": row.due_at < now}
                for row in pending.order_by("due_at", "id")[:limit]
            ],
        }
        contacts = leads_for(member).exclude(status__in=[Lead.Status.WON, Lead.Status.LOST])
        sections["people_to_contact"] = {
            "available": True, "count": contacts.count(),
            "unassigned": contacts.filter(assigned_to__isnull=True).count(),
            "items": [{"id": str(row.id), "record_type": "lead", "name": row.name,
                       "email": row.email, "status": row.status}
                      for row in contacts.order_by("created_at", "id")[:limit]],
        }
    else:
        sections["followups"] = {"available": False, "reason": "crm_leads_access_required"}
        sections["people_to_contact"] = {"available": False, "reason": "crm_leads_access_required"}
    if can_read(member, "deals"):
        pending = deals_visible_to(member).filter(organization_id=member.organization_id, status=Deal.Status.DRAFT)
        sections["draft_bookings"] = {
            "available": True, "count": pending.count(),
            "items": [{"id": str(row.id), "record_type": "deal", "title": row.title,
                       "status": row.status, "action": "view_record"}
                      for row in pending.order_by("created_at", "id")[:limit]],
        }
    else:
        sections["draft_bookings"] = {"available": False, "reason": "crm_deals_access_required"}
    if can_read(member, "payments", "finance"):
        payments = payments_visible_to(member).filter(
            organization_id=member.organization_id, deal__organization_id=member.organization_id,
            deal__deleted_at__isnull=True,
        )
        pending = payments.filter(status__in=[DealPayment.Status.PENDING, DealPayment.Status.VERIFIED])
        sections["accounts_review"] = {
            "available": True,
            "pending_verification": pending.filter(status=DealPayment.Status.PENDING).count(),
            "pending_approval": pending.filter(status=DealPayment.Status.VERIFIED).count(),
            "items": [{"id": str(row.id), "record_type": "deal_payment", "deal_id": str(row.deal_id),
                       "status": row.status, "action": "view_record"}
                      for row in pending.order_by("created_at", "id")[:limit]],
        }
    else:
        sections["accounts_review"] = {"available": False, "reason": "finance_payments_access_required"}
    mail = mailbox_status(member)
    return {
        "generated_at": now, "organization_id": str(member.organization_id),
        "user_id": str(member.user_id), "role": member.role,
        "scope": "assigned_records" if member.role == Role.SALES else "permitted_organization_records",
        "organization_timezone": member.organization.timezone, "sections": sections,
        "capabilities": {"email_drafts": bool(templates_for(member)), "mailbox_sync": mail["sync_enabled"], "email_sending": mail["send_enabled"]},
        "unavailable_sources": ["generic_employee_tasks", "invoice_approval_queue"] + ([] if mail["connected"] else ["mailbox_messages"]),
    }


def templates_for(member):
    return [
        {"key": key, "version": 1, "label": value["label"], "record_type": value["record_type"],
         "mode": "draft_only"}
        for key, value in TEMPLATES.items()
        if member.role in value["roles"] and can_read(member, value["resource"])
    ]


def template_catalog(membership):
    return templates_for(verified_membership(membership))


def email_draft(membership, *, template_key, record_id):
    member = verified_membership(membership)
    if template_key not in {template["key"] for template in templates_for(member)}:
        raise PermissionDenied("This template is not available for your role and license.")
    kind = TEMPLATES[template_key]["record_type"]
    extra = {}
    if kind == "lead":
        record = leads_for(member).filter(pk=record_id).first()
        if not record:
            raise NotFound("Record not found.")
        contact_name, recipient = record.name, record.email
    elif kind == "customer":
        records = Customer.objects.filter(organization_id=member.organization_id)
        if member.role == Role.SALES:
            records = records.filter(
                Q(leads__assigned_to_id=member.user_id, leads__organization_id=member.organization_id, leads__deleted_at__isnull=True)
                | Q(deals__salesperson_id=member.user_id, deals__organization_id=member.organization_id, deals__deleted_at__isnull=True)
            ).distinct()
        record = records.filter(pk=record_id).first()
        if not record:
            raise NotFound("Record not found.")
        contact_name, recipient = record.name, record.email
    else:
        record = followups_for(member).filter(pk=record_id, status=FollowUp.Status.PENDING).first()
        if not record:
            raise NotFound("Record not found.")
        assignee = Membership.objects.select_related("user").filter(
            organization_id=member.organization_id, user_id=record.assigned_to_id,
            is_active=True, user__is_active=True,
        ).first()
        if (assignee is None or assignee.role not in Role.values
                or not has_permission(assignee.role, "leads", "read")):
            raise ValidationError("The assignee needs active prospect access in this organization.")
        contact_name = assignee.user.full_name or assignee.user.email
        recipient = assignee.user.email
        extra = {"prospect_name": record.lead.name,
                 "due_at": timezone.localtime(record.due_at, organization_zone(member.organization.timezone)).isoformat()}
    return {
        **render_draft(template_key, contact_name=contact_name, recipient=recipient,
                       sender_name=member.user.full_name or member.user.email,
                       company_name=member.organization.name, **extra),
        "template_key": template_key, "template_version": 1,
        "source": {"record_type": kind, "id": str(record.id)},
        "organization_id": str(member.organization_id), "mode": "draft_only", "sent": False,
        "sender": {"user_id": str(member.user_id), "mailbox_connected": False},
    }


def mailbox_status(membership):
    from .mail_services import status
    return status(membership)
