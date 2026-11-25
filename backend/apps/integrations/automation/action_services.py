"""Native task rules: no email, providers, invoice changes or payment decisions."""
from datetime import timedelta
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from apps.core.exceptions import Conflict
from apps.integrations.models import AutomationAction, AutomationActionEvent, AutomationActionRun, AutomationNotice
from apps.organizations.models import Membership, Organization
from apps.rbac.roles import Role
from apps.sales.models import FollowUp, Lead
from .mail_crypto import setting
from .services import can_read, day_window, verified_membership

DEPARTMENTS = {
    "dashboard": ("Dashboard", Role.CEO),
    "customers": ("Customers", Role.SALES),
    "sales": ("Sales", Role.SALES),
    "accounts": ("Accounts / Finance", Role.ACCOUNTS),
    "operations": ("Operations", Role.OPERATIONS),
    "analytics": ("Analytics", Role.CEO),
    "reports": ("Reports", Role.CEO),
    "automation": ("Automation & Inbox", Role.CEO),
    "marketing": ("Marketing", Role.SALES),
    "excel_campaign": ("Excel email campaign", Role.SALES),
    "administration": ("Administration / Settings", Role.ADMIN),
}
MANAGERS = {Role.CEO, Role.ADMIN}


def escalation_hours():
    try:
        value = int(setting("AUTOMATION_TASK_ESCALATE_HOURS", "24"))
        if not 1 <= value <= 720: raise ValueError()
        return value
    except (TypeError, ValueError):
        raise ValidationError("Configure an escalation interval between 1 and 720 hours.") from None


def members(org):
    return Membership.objects.select_related("user").filter(organization=org, is_active=True, user__is_active=True, role__in=Role.values)


def manager(member):
    if member.role not in MANAGERS:
        raise PermissionDenied("Only a CEO or administrator can assign department work.")


def eligible(org, user_id, department):
    if not user_id:
        return None
    member = members(org).filter(user_id=user_id).first()
    if not member or member.role not in {DEPARTMENTS[department][1], *MANAGERS}:
        raise ValidationError("Choose an active employee in the selected department.")
    return member.user_id


def visible(member):
    rows = AutomationAction.objects.filter(organization_id=member.organization_id).exclude(state="deleted")
    if not can_read(member, "leads"):
        rows = rows.filter(source_id__isnull=True)
    if member.role not in MANAGERS:
        departments = [key for key, (_, role) in DEPARTMENTS.items() if role == member.role]
        rows = rows.filter(assigned_to_id=member.user_id, department__in=departments)
    return rows


def event(task, code, actor=None, *, created=False):
    if not created:
        task.version += 1
    task.save()
    AutomationActionEvent.objects.create(task=task, version=task.version, code=code, actor_id=actor)


def notice(task, recipients, kind, key):
    for recipient in recipients:
        AutomationNotice.objects.get_or_create(task=task, recipient_id=recipient, key=key, defaults={"kind": kind})


def assigned_notice(task):
    if task.assigned_to_id:
        notice(task, [task.assigned_to_id], "assigned", f"assigned:{task.cycle}:{task.version}")


def reconcile_organization(org_id, *, now=None):
    """Worker entry point: tenancy is explicit, and entitlement is checked on every pass."""
    now = now or timezone.now()
    org = Organization.objects.filter(pk=org_id, status=Organization.Status.ACTIVE).first()
    if not org:
        return {"skipped": True}
    try:
        license = org.license
    except Organization.license.RelatedObjectDoesNotExist:
        return {"skipped": True}
    if not license.is_valid or "automation" not in license.plan.modules:
        return {"skipped": True}
    run, _ = AutomationActionRun.objects.get_or_create(organization=org)
    lease = now + timedelta(minutes=2)
    claimed = AutomationActionRun.objects.filter(pk=run.pk).filter(Q(lease_until__isnull=True) | Q(lease_until__lt=now)).update(lease_until=lease)
    if not claimed:
        raise Conflict("Automation rules are already running for this organization.")
    try:
        hours = escalation_hours()
        _, day_end = day_window(now, org.timezone)
        with transaction.atomic():
            current = AutomationActionRun.objects.select_for_update().get(pk=run.pk)
            if current.lease_until != lease or timezone.now() >= lease:
                raise Conflict("Automation rule lease expired.")
            ceos = list(members(org).filter(role=Role.CEO).values_list("user_id", flat=True))
            eligible_sales = set(members(org).filter(role__in=[Role.SALES, Role.ADMIN, Role.CEO]).values_list("user_id", flat=True))
            source_rows = FollowUp.all_objects.select_related("lead").filter(organization=org, lead__organization=org)
            existing = {row.source_id: row for row in AutomationAction.objects.filter(organization=org, source_id__isnull=False)}
            seen = set()
            created_count = closed_count = 0
            if "crm" in license.plan.modules:
                for source in source_rows:
                    seen.add(source.id)
                    task = existing.get(source.id)
                    active = (source.deleted_at is None and source.lead.deleted_at is None and source.status == FollowUp.Status.PENDING
                              and source.lead.status not in {Lead.Status.WON, Lead.Status.LOST})
                    if not task and (not active or source.due_at >= day_end):
                        continue
                    if not active:
                        if task.state != "closed":
                            task.state, task.close_reason = "closed", "source_" + source.status if source.status != "pending" else "source_unavailable"
                            event(task, "source_closed"); closed_count += 1
                        continue
                    assignee = source.assigned_to_id if source.assigned_to_id in eligible_sales else None
                    title = ("Contact " + source.lead.name)[:240]
                    if task is None:
                        task = AutomationAction(organization=org, source_key=f"followup:{source.id}", source_id=source.id,
                            prospect_id=source.lead_id, title=title, department="sales", assigned_to_id=assignee, due_at=source.due_at)
                        event(task, "rule_created", created=True); assigned_notice(task); created_count += 1
                    else:
                        changed = task.title != title or task.due_at != source.due_at or task.assigned_to_id != assignee or task.state != "open"
                        notify_assignment = task.assigned_to_id != assignee or task.state != "open"
                        if task.state != "open":
                            task.cycle += 1
                        if task.due_at != source.due_at or task.state != "open":
                            task.escalated_at = None
                        task.title, task.assigned_to_id, task.due_at, task.state, task.close_reason = title, assignee, source.due_at, "open", ""
                        if changed:
                            event(task, "source_updated")
                            if notify_assignment: assigned_notice(task)
            for source_id, task in existing.items():
                if (source_id not in seen or "crm" not in license.plan.modules) and task.state != "closed":
                    task.state, task.close_reason, task.title = "closed", "source_unavailable", "Unavailable follow-up"
                    event(task, "source_closed"); closed_count += 1
            # Manual assignment is also revalidated if an employee leaves or changes department.
            for task in AutomationAction.objects.select_for_update().filter(organization=org, state="open"):
                if task.assigned_to_id:
                    try: eligible(org, task.assigned_to_id, task.department)
                    except ValidationError:
                        task.assigned_to_id = None; event(task, "assignee_unavailable")
                if not task.assigned_to_id:
                    notice(task, ceos, "assignment_required", f"unassigned:{task.cycle}")
                if task.due_at <= now - timedelta(hours=hours) and task.escalated_at is None:
                    task.escalated_at = now; event(task, "escalated")
                    notice(task, ceos, "escalated", f"escalated:{task.cycle}")
            current.last_run_at, current.lease_until = now, None
            current.save(update_fields=["last_run_at", "lease_until", "updated_at"])
        return {"created": created_count, "closed": closed_count, "last_run_at": now}
    finally:
        AutomationActionRun.objects.filter(pk=run.pk, lease_until=lease).update(lease_until=None)


def task_data(task):
    return {"id": str(task.id), "title": task.title, "department": task.department,
            "section_label": DEPARTMENTS.get(task.department, (task.department, None))[0], "details": task.details, "state": task.state,
            "due_at": task.due_at, "assigned_to_id": str(task.assigned_to_id) if task.assigned_to_id else None,
            "assigned_to_name": task.assigned_to.full_name or task.assigned_to.email if task.assigned_to else None,
            "escalated": task.escalated_at is not None, "source": ("sales_followup" if task.source_id else "enquiry" if task.source_key.startswith("enquiry:") else "manual"),
            "source_id": str(task.source_id) if task.source_id else None,
            "prospect_id": str(task.prospect_id) if task.prospect_id else None,
            "version": task.version, "close_reason": task.close_reason}


def overview(membership, *, assigned_only=False, section=None):
    member = verified_membership(membership)
    now = timezone.now(); start, end = day_window(now, member.organization.timezone)
    rows = visible(member).select_related("assigned_to")
    if section is not None:
        if section not in DEPARTMENTS:
            raise NotFound("CRM section not found.")
        rows = rows.filter(department=section)
    personal = assigned_only or (section is not None and member.role != Role.CEO)
    can_manage = not assigned_only and section is None and member.role in MANAGERS
    if personal:
        rows = rows.filter(assigned_to_id=member.user_id)
    active = rows.filter(state="open")
    notices = AutomationNotice.objects.filter(recipient_id=member.user_id, task__in=rows).select_related("task")
    run = AutomationActionRun.objects.filter(organization_id=member.organization_id).first()
    employees = members(member.organization) if can_manage else members(member.organization).none()
    return {"can_manage": can_manage, "counts": {"open": active.count(), "today": active.filter(due_at__gte=start, due_at__lt=end).count(),
        "overdue": active.filter(due_at__lt=now).count(), "unassigned": active.filter(assigned_to__isnull=True).count(),
        "escalated": active.filter(escalated_at__isnull=False).count()},
        "departments": [{"key": key, "label": label, "assignee_role": role, "open": active.filter(department=key).count(), "overdue": active.filter(department=key, due_at__lt=now).count()} for key, (label, role) in DEPARTMENTS.items()] if not assigned_only and section is None else [],
        "items": [task_data(task) for task in rows.order_by("-state", "due_at", "id")[:100]],
        "employees": [{"id": str(person.user_id), "name": person.user.full_name or person.user.email, "role": person.role} for person in employees.order_by("user_id")],
        "notifications": [{"id": str(note.id), "task_id": str(note.task_id), "title": note.task.title, "kind": note.kind,
                           "read": note.read_at is not None, "created_at": note.created_at} for note in notices.order_by("-created_at")[:30]],
        "unread": notices.filter(read_at__isnull=True).count(), "last_run_at": run.last_run_at if run else None,
        "escalate_after_hours": escalation_hours()}


def create(membership, *, title, department, due_at, idempotency_key, assigned_to_id=None):
    member = verified_membership(membership); manager(member)
    assignee = eligible(member.organization, assigned_to_id, department)
    key = "manual:" + str(idempotency_key)
    with transaction.atomic():
        task, made = AutomationAction.objects.get_or_create(organization=member.organization, source_key=key,
            defaults={"title": title, "department": department, "due_at": due_at, "assigned_to_id": assignee})
        if not made and (task.state == "deleted" or task.title != title or task.department != department or task.due_at != due_at or task.assigned_to_id != assignee):
            raise Conflict("This creation key already identifies a different task.")
        if made:
            event(task, "manual_created", member.user_id, created=True); assigned_notice(task)
    return task_data(task)


def update(membership, task_id, *, version, operation, assigned_to_id=None):
    member = verified_membership(membership)
    with transaction.atomic():
        task = visible(member).select_for_update().filter(pk=task_id).first()
        if not task: raise NotFound("Task not found.")
        if task.version != version: raise Conflict("This task changed. Refresh before updating it.")
        if task.source_id:
            raise ValidationError("Update the original Sales follow-up; automation will synchronize its status and assignment.")
        if operation == "delete":
            manager(member)
            if task.source_id is not None or not task.source_key.startswith("manual:"):
                raise ValidationError("Only manually created tasks can be deleted here.")
            task.state, task.close_reason = "deleted", "manual_deleted"
            event(task, "deleted", member.user_id)
        elif operation == "assign":
            manager(member)
            if task.state != "open": raise ValidationError("A closed task cannot be assigned.")
            task.assigned_to_id = eligible(member.organization, assigned_to_id, task.department)
            event(task, "assigned", member.user_id); assigned_notice(task)
        else:
            if task.state == "closed": return task_data(task)
            task.state, task.close_reason = "closed", "manual_completed"
            event(task, "completed", member.user_id)
        return task_data(task)


def read_notice(membership, notice_id):
    member = verified_membership(membership)
    count = AutomationNotice.objects.filter(pk=notice_id, recipient_id=member.user_id, task__in=visible(member)).update(read_at=timezone.now())
    if not count: raise NotFound("Notification not found.")
    return {"read": True}


def history(membership, task_id):
    member = verified_membership(membership)
    task = visible(member).filter(pk=task_id).first()
    if not task: raise NotFound("Task not found.")
    return {"items": list(task.events.order_by("version").values("version", "code", "actor_id", "created_at"))}
