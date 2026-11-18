from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.audit.services import log_action
from apps.core.tenancy import get_current_org_id
from apps.core.viewsets import TenantModelViewSet

from . import services
from .deal_serializers import DealSerializer
from .models import Deal
from .selectors import deals_visible_to

# Deals are part of the CRM module (same as leads and customers).
DEALS_LICENSE_MODULE = "crm"


class DealViewSet(TenantModelViewSet):
    """Bookings. Sales see only their own deals; Accounts and Admin can read all."""

    model = Deal
    serializer_class = DealSerializer
    rbac_resource = "deals"
    license_module = DEALS_LICENSE_MODULE
    rbac_actions = {"confirm": "update"}

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # schema generation has no logged-in user
            return Deal.objects.none()
        qs = deals_visible_to(self.request.membership).order_by("-created_at", "-id")
        p = self.request.query_params
        if self.action == "list":
            if p.get("status"):
                qs = qs.filter(status=p["status"].strip().upper())
            if p.get("lead"):
                qs = qs.filter(lead_id=p["lead"])
            if p.get("customer"):
                qs = qs.filter(customer_id=p["customer"])
        return qs

    @transaction.atomic
    def perform_create(self, serializer):
        user = self.request.user
        lead = serializer.validated_data.get("lead")
        if lead is not None and lead.assigned_to_id not in (None, user.pk):
            raise PermissionDenied("This prospect is assigned to another salesperson.")
        if "customer" not in serializer.validated_data:
            serializer.validated_data["customer"] = None
        obj = serializer.save(organization_id=get_current_org_id(), created_by=user, salesperson=user)
        log_action(request=self.request, action="create", instance=obj, changes=serializer.data)

    def perform_destroy(self, instance):
        if instance.payments.exists():
            raise ValidationError({"detail": ["A deal with recorded payments cannot be deleted."]})
        if instance.status == Deal.Status.CONFIRMED:
            raise ValidationError({"detail": ["A confirmed booking cannot be deleted."]})
        super().perform_destroy(instance)

    @extend_schema(request=None, responses=DealSerializer)
    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        """DRAFT -> CONFIRMED (safe to repeat)."""
        deal = self.get_object()
        deal = services.confirm_deal(membership=request.membership, deal_id=deal.pk, request=request)
        return Response(DealSerializer(deal).data)
