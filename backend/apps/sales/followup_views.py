from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.licensing.permissions import HasActiveLicense
from apps.rbac.permissions import HasRBACPermission
from apps.rbac.roles import Role

from . import services
from .lifecycle_serializers import FollowUpCompleteSerializer, FollowUpSerializer
from .models import FollowUp


def parse_when(value, field, end_of_day=False):
    """Accept a full ISO datetime, or a plain date (start of day, or end of day for range ends)."""
    dt = parse_datetime(value)
    if dt is None:
        d = parse_date(value)
        if d is None:
            raise ValidationError({field: ["Use an ISO date or datetime."]})
        from datetime import datetime, time
        dt = datetime.combine(d, time.max if end_of_day else time.min)
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt)
    return dt


LIST_PARAMS = [
    OpenApiParameter("status", str, description="pending | completed | cancelled"),
    OpenApiParameter("overdue", bool, description="true = pending and past due"),
    OpenApiParameter("due_from", str, description="ISO date or datetime"),
    OpenApiParameter("due_to", str, description="ISO date or datetime (a plain date means end of that day)"),
    OpenApiParameter("lead", str, description="prospect id"),
    OpenApiParameter("assigned_to", str, description="user id (CEO/Admin only; Sales always see their own)"),
]


@extend_schema_view(list=extend_schema(parameters=LIST_PARAMS))
class FollowUpViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Scheduled follow-up tasks. Sales see their own; CEO/Admin see everyone's."""

    serializer_class = FollowUpSerializer
    permission_classes = [IsAuthenticated, HasActiveLicense, HasRBACPermission]
    rbac_resource = "leads"
    rbac_actions = {"complete": "update"}
    license_module = "crm"

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # schema generation has no logged-in user
            return FollowUp.objects.none()
        qs = FollowUp.objects.select_related("lead")
        membership = self.request.membership
        if membership.role == Role.SALES.value:
            qs = qs.filter(assigned_to_id=membership.user_id)
        if self.action == "list":
            p = self.request.query_params
            if p.get("status"):
                qs = qs.filter(status=p["status"].strip().lower())
            if p.get("overdue") in ("1", "true", "True"):
                qs = qs.filter(status=FollowUp.Status.PENDING, due_at__lt=timezone.now())
            if p.get("due_from"):
                qs = qs.filter(due_at__gte=parse_when(p["due_from"], "due_from"))
            if p.get("due_to"):
                qs = qs.filter(due_at__lte=parse_when(p["due_to"], "due_to", end_of_day=True))
            if p.get("lead"):
                qs = qs.filter(lead_id=p["lead"])
            if p.get("assigned_to") and membership.role != Role.SALES.value:
                qs = qs.filter(assigned_to_id=p["assigned_to"])
        return qs.order_by("due_at", "id")

    @extend_schema(request=FollowUpCompleteSerializer, responses=FollowUpSerializer)
    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        followup = self.get_object()
        s = FollowUpCompleteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        followup = services.complete_followup(
            membership=request.membership, followup_id=followup.pk,
            interaction_id=s.validated_data["interaction"], request=request,
        )
        return Response(FollowUpSerializer(followup).data)
