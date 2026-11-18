import uuid

from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.licensing.permissions import HasActiveLicense
from apps.rbac.permissions import HasRBACPermission

from . import services
from .models import DealPayment
from .selectors import payment_history, payments_visible_to
from .serializers import (
    PaymentCreateSerializer,
    PaymentHistorySerializer,
    PaymentSerializer,
    PaymentUpdateSerializer,
    RejectSerializer,
    RemarksSerializer,
)

# Must be a module name that your licensing plans use. See check (b) in section 0.
PAYMENTS_LICENSE_MODULE = "finance"


def _uuid_or_400(value, field):
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise ValidationError({field: ["Enter a valid ID."]})


class DealPaymentViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Sales records and submits payments; Accounts verifies, approves or rejects them.

    Every state change goes through finance.services, never through the serializer.
    """

    serializer_class = PaymentSerializer
    permission_classes = [IsAuthenticated, HasActiveLicense, HasRBACPermission]
    rbac_resource = "payments"
    rbac_actions = {
        "submit": "submit",
        "verify": "verify",
        "approve": "approve",
        "reject": "reject",
        "history": "read",
        "invoice_eligible": "read",
    }
    license_module = PAYMENTS_LICENSE_MODULE

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # schema generation has no logged-in user
            return DealPayment.objects.none()
        qs = payments_visible_to(self.request.membership)
        params = self.request.query_params
        if params.get("status"):
            qs = qs.filter(status=params["status"].strip().upper())
        if params.get("payment_mode"):
            qs = qs.filter(payment_mode=params["payment_mode"].strip().upper())
        if params.get("deal"):
            qs = qs.filter(deal_id=_uuid_or_400(params["deal"], "deal"))
        if params.get("search"):
            qs = qs.filter(reference_number__icontains=params["search"].strip())
        return qs.order_by("-created_at")

    # ---- Sales -------------------------------------------------------------------

    @extend_schema(request=PaymentCreateSerializer, responses={201: PaymentSerializer})
    def create(self, request):
        serializer = PaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        payment = services.create_payment(
            membership=request.membership, request=request, deal_id=data.pop("deal"), **data
        )
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=PaymentUpdateSerializer, responses=PaymentSerializer)
    def partial_update(self, request, pk=None):
        payment = self.get_object()
        serializer = PaymentUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if not serializer.validated_data:
            raise ValidationError({"detail": ["Nothing to update."]})
        payment = services.update_payment(
            membership=request.membership, request=request,
            payment_id=payment.pk, **serializer.validated_data,
        )
        return Response(PaymentSerializer(payment).data)

    @extend_schema(request=None, responses=PaymentSerializer)
    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        payment = self.get_object()
        payment = services.submit_payment(
            membership=request.membership, request=request, payment_id=payment.pk
        )
        return Response(PaymentSerializer(payment).data)

    # ---- Accounts ----------------------------------------------------------------

    @extend_schema(request=RemarksSerializer, responses=PaymentSerializer)
    @action(detail=True, methods=["post"])
    def verify(self, request, pk=None):
        payment = self.get_object()
        serializer = RemarksSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.verify_payment(
            membership=request.membership, request=request, payment_id=payment.pk,
            remarks=serializer.validated_data["remarks"],
        )
        return Response(PaymentSerializer(payment).data)

    @extend_schema(request=RemarksSerializer, responses=PaymentSerializer)
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        payment = self.get_object()
        serializer = RemarksSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.approve_payment(
            membership=request.membership, request=request, payment_id=payment.pk,
            remarks=serializer.validated_data["remarks"],
        )
        return Response(PaymentSerializer(payment).data)

    @extend_schema(request=RejectSerializer, responses=PaymentSerializer)
    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        payment = self.get_object()
        serializer = RejectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.reject_payment(
            membership=request.membership, request=request, payment_id=payment.pk,
            reason=serializer.validated_data["reason"],
        )
        return Response(PaymentSerializer(payment).data)

    # ---- Read-only extras --------------------------------------------------------

    @extend_schema(responses=PaymentSerializer(many=True))
    @action(detail=False, methods=["get"], url_path="invoice-eligible")
    def invoice_eligible(self, request):
        """Approved payments, ready for invoice preparation."""
        qs = payments_visible_to(request.membership).filter(
            status=DealPayment.Status.APPROVED
        ).order_by("-approved_at")
        page = self.paginate_queryset(qs)
        if page is not None:
            return self.get_paginated_response(PaymentSerializer(page, many=True).data)
        return Response(PaymentSerializer(qs, many=True).data)

    @extend_schema(responses=PaymentHistorySerializer(many=True))
    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        """Full audit trail of one payment."""
        payment = self.get_object()
        entries = payment_history(payment)
        return Response(PaymentHistorySerializer(entries, many=True).data)