"""Tenant-scoped CEO exception digest, shared by the CRM and scheduled worker."""
from secrets import compare_digest

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.tenancy import tenant_context
from apps.organizations.models import Membership
from apps.rbac.roles import Role
from apps.sales.models import FollowUp, Lead
from . import action_services, services
from .mail_crypto import setting
from .serializers import EmptyQuerySerializer
from .views import AutomationView


def exception_digest(membership):
    member = services.verified_membership(membership)
    if member.role != Role.CEO:
        raise PermissionDenied('Only a CEO can view this digest.')

    now = timezone.now()
    zone = services.organization_zone(member.organization.timezone)
    _, day_end = services.day_window(now, member.organization.timezone)
    open_tasks = action_services.visible(member).filter(state='open')
    unassigned = open_tasks.filter(assigned_to__isnull=True)
    manual = open_tasks.filter(source_id__isnull=True)
    manual_counts = manual.aggregate(overdue=Count('id', filter=Q(due_at__lt=now)),
                                     due_later_today=Count('id', filter=Q(due_at__gte=now, due_at__lt=day_end)))
    followup_counts = None
    if services.can_read(member, 'leads'):
        pending = services.followups_for(member).filter(status=FollowUp.Status.PENDING).exclude(
            lead__status__in=[Lead.Status.WON, Lead.Status.LOST],
        )
        followup_counts = pending.aggregate(overdue=Count('id', filter=Q(due_at__lt=now)),
                                            due_later_today=Count('id', filter=Q(due_at__gte=now, due_at__lt=day_end)))
    return {
        'organization': member.organization.name,
        'date': now.astimezone(zone).date().isoformat(),
        'timezone': member.organization.timezone,
        'followups': followup_counts,
        'overdue_manual_tasks': manual_counts['overdue'],
        'manual_tasks_due_later_today': manual_counts['due_later_today'],
        'unassigned_tasks': unassigned.count(),
    }


class CeoDigestView(AutomationView):
    def get(self, request):
        EmptyQuerySerializer(data=request.query_params).is_valid(raise_exception=True)
        return Response(exception_digest(request.membership), headers={'Cache-Control': 'no-store'})


class ScheduledCeoDigestView(APIView):
    authentication_classes = []
    permission_classes = []

    def get(self, request):
        token = setting('AUTOMATION_CEO_DIGEST_TOKEN')
        org_slug = setting('AUTOMATION_CEO_DIGEST_ORG_SLUG')
        recipient = setting('AUTOMATION_CEO_DIGEST_RECIPIENT')
        supplied = request.headers.get('X-CRM-Digest-Key', '')
        if not (token and org_slug and recipient) or not compare_digest(token.encode(), supplied.encode()):
            raise PermissionDenied('Scheduled digest access is unavailable.')
        EmptyQuerySerializer(data=request.query_params).is_valid(raise_exception=True)
        member = Membership.objects.filter(organization__slug=org_slug, user__email__iexact=recipient,
                                           role=Role.CEO, is_active=True, user__is_active=True).first()
        if member is None:
            raise PermissionDenied('Scheduled digest access is unavailable.')
        with tenant_context(member.organization_id):
            digest = exception_digest(member)
        return Response({**digest, 'recipient': member.user.email}, headers={'Cache-Control': 'no-store'})
