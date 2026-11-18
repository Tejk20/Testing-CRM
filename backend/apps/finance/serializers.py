from decimal import Decimal

from rest_framework import serializers

from apps.audit.models import AuditLog

from .models import DealPayment


class PaymentSerializer(serializers.ModelSerializer):
    """What the API returns for a payment."""

    deal_title = serializers.CharField(source="deal.title", read_only=True)
    customer = serializers.UUIDField(source="deal.customer_id", read_only=True, allow_null=True)
    customer_name = serializers.CharField(source="deal.customer.name", read_only=True, allow_null=True)
    is_invoice_eligible = serializers.BooleanField(read_only=True)

    class Meta:
        model = DealPayment
        fields = [
            "id", "deal", "deal_title", "customer", "customer_name",
            "amount", "payment_mode", "reference_number", "received_on", "notes",
            "status", "created_by",
            "submitted_by", "submitted_at",
            "verified_by", "verified_at",
            "approved_by", "approved_at",
            "rejected_by", "rejected_at", "rejection_reason",
            "is_invoice_eligible", "created_at", "updated_at",
        ]
        read_only_fields = fields


class PaymentCreateSerializer(serializers.Serializer):
    deal = serializers.UUIDField()
    amount = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    payment_mode = serializers.ChoiceField(choices=DealPayment.Mode.choices)
    reference_number = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=""
    )
    received_on = serializers.DateField()
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class PaymentUpdateSerializer(serializers.Serializer):
    amount = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=Decimal("0.01"), required=False
    )
    payment_mode = serializers.ChoiceField(choices=DealPayment.Mode.choices, required=False)
    reference_number = serializers.CharField(max_length=100, required=False, allow_blank=True)
    received_on = serializers.DateField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class RemarksSerializer(serializers.Serializer):
    remarks = serializers.CharField(
        max_length=1000, required=False, allow_blank=True, default=""
    )


class RejectSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=1000)


class PaymentHistorySerializer(serializers.ModelSerializer):
    actor_email = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = ["id", "action", "actor", "actor_email", "changes", "created_at"]
        read_only_fields = fields

    def get_actor_email(self, obj):
        return obj.actor.email if obj.actor else None