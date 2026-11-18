from apps.core.viewsets import TenantModelViewSet

from .models import Lead
from .serializers import LeadSerializer


class LeadViewSet(TenantModelViewSet):
    model = Lead
    serializer_class = LeadSerializer
    rbac_resource = "leads"
    license_module = "crm"

    def get_queryset(self):
        qs = super().get_queryset()
        status = self.request.query_params.get("status")
        return qs.filter(status=status) if status else qs
from django.db import transaction
from django.utils.dateparse import parse_date
from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.core.viewsets import TenantModelViewSet

from . import services
from .followup_views import parse_when
from .lifecycle_serializers import (
    ConvertResultSerializer,
    ConvertSerializer,
    InteractionCreatedSerializer,
    InteractionCreateSerializer,
    InteractionSerializer,
    StatusEventSerializer,
)
from .models import Lead
from .serializers import LeadSerializer


def _date_or_400(value, field):
    d = parse_date(value)
    if d is None:
        raise ValidationError({field: ["Use YYYY-MM-DD."]})
    return d


LEAD_LIST_PARAMS = [
    OpenApiParameter("status", str, description="new | contacted | qualified | won | lost"),
    OpenApiParameter("search", str, description="matches name, email or phone"),
    OpenApiParameter("assigned_to", str, description="user id"),
    OpenApiParameter("customer", str, description="customer id"),
    OpenApiParameter("created_from", str, description="YYYY-MM-DD"),
    OpenApiParameter("created_to", str, description="YYYY-MM-DD"),
]


@extend_schema_view(list=extend_schema(parameters=LEAD_LIST_PARAMS))
class LeadViewSet(TenantModelViewSet):
    """Prospects (internal name: Lead)."""

    model = Lead
    serializer_class = LeadSerializer
    rbac_resource = "leads"
    license_module = "crm"
    rbac_actions = {
        "interactions": "read",
        "create_interaction": "update",
        "status_history": "read",
        "convert": "update",
    }

    def get_queryset(self):
        qs = super().get_queryset().order_by("-created_at", "-id")
        if self.action != "list":
            return qs
        p = self.request.query_params
        if p.get("status"):
            qs = qs.filter(status=p["status"])
        if p.get("search"):
            term = p["search"].strip()
            qs = qs.filter(Q(name__icontains=term) | Q(email__icontains=term) | Q(phone__icontains=term))
        if p.get("assigned_to"):
            qs = qs.filter(assigned_to_id=p["assigned_to"])
        if p.get("customer"):
            qs = qs.filter(customer_id=p["customer"])
        if p.get("created_from"):
            qs = qs.filter(created_at__date__gte=_date_or_400(p["created_from"], "created_from"))
        if p.get("created_to"):
            qs = qs.filter(created_at__date__lte=_date_or_400(p["created_to"], "created_to"))
        return qs

    # ---- status history: every status change is recorded, whoever makes it ----------------

    @transaction.atomic
    def perform_create(self, serializer):
        super().perform_create(serializer)
        lead = serializer.instance
        services.record_status_change(
            lead=lead, from_status="", to_status=lead.status, actor=self.request.user, request=self.request,
            reason="Created",
        )

    @transaction.atomic
    def perform_update(self, serializer):
        old_status = serializer.instance.status
        super().perform_update(serializer)
        lead = serializer.instance
        if lead.status != old_status:
            services.record_status_change(
                lead=lead, from_status=old_status, to_status=lead.status, actor=self.request.user,
                request=self.request,
            )

    @extend_schema(responses=StatusEventSerializer(many=True))
    @action(detail=True, methods=["get"], url_path="status-history")
    def status_history(self, request, pk=None):
        lead = self.get_object()
        page = self.paginate_queryset(lead.status_events.all())
        return self.get_paginated_response(StatusEventSerializer(page, many=True).data)

    # ---- interactions: GET lists, POST appends (never edited or deleted) -------------------

    @extend_schema(
        parameters=[
            OpenApiParameter("occurred_from", str, description="ISO date or datetime"),
            OpenApiParameter("occurred_to", str, description="ISO date or datetime"),
        ],
        responses=InteractionSerializer(many=True),
    )
    @action(detail=True, methods=["get"], url_path="interactions")
    def interactions(self, request, pk=None):
        lead = self.get_object()
        qs = lead.interactions.all()
        p = request.query_params
        if p.get("occurred_from"):
            qs = qs.filter(occurred_at__gte=parse_when(p["occurred_from"], "occurred_from"))
        if p.get("occurred_to"):
            qs = qs.filter(occurred_at__lte=parse_when(p["occurred_to"], "occurred_to", end_of_day=True))
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(InteractionSerializer(page, many=True).data)

    @interactions.mapping.post
    @extend_schema(request=InteractionCreateSerializer, responses={201: InteractionCreatedSerializer})
    def create_interaction(self, request, pk=None):
        lead = self.get_object()
        s = InteractionCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        interaction, followup = services.log_interaction(
            membership=request.membership, lead_id=lead.pk, occurred_at=d["occurred_at"],
            response=d["response"], method=d["method"], outcome=d["outcome"], notes=d["notes"],
            next_followup_at=d["next_followup_at"], corrects_id=d["corrects"], request=request,
        )
        from .lifecycle_serializers import FollowUpSerializer
        return Response(
            {
                "interaction": InteractionSerializer(interaction).data,
                "followup": FollowUpSerializer(followup).data if followup else None,
            },
            status=201,
        )

    # ---- conversion ------------------------------------------------------------------------

    @extend_schema(request=ConvertSerializer, responses=ConvertResultSerializer)
    @action(detail=True, methods=["post"])
    def convert(self, request, pk=None):
        lead = self.get_object()
        s = ConvertSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = dict(s.validated_data)
        result = services.convert_lead(
            membership=request.membership, lead_id=lead.pk, deal_id=d.pop("deal"),
            customer_id=d.pop("customer"), allow_duplicate=d.pop("allow_duplicate"),
            customer_data=d, request=request,
        )
        return Response(ConvertResultSerializer(result).data)
