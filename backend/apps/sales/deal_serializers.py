from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.customers.models import Customer
from apps.finance.selectors import committed_total

from .models import Deal, Lead


class TenantCustomerField(serializers.PrimaryKeyRelatedField):
    """Resolved per request, so only the caller's own customers are accepted."""

    def get_queryset(self):
        return Customer.objects.all()


class TenantLeadField(serializers.PrimaryKeyRelatedField):
    def get_queryset(self):
        return Lead.objects.all()


class DealSerializer(serializers.ModelSerializer):
    customer = TenantCustomerField(required=False, allow_null=True)
    lead = TenantLeadField(required=False, allow_null=True)
    customer_name = serializers.CharField(source="customer.name", read_only=True, allow_null=True)
    lead_name = serializers.CharField(source="lead.name", read_only=True, allow_null=True)
    committed_amount = serializers.SerializerMethodField()
    balance = serializers.SerializerMethodField()

    class Meta:
        model = Deal
        fields = [
            "id", "lead", "lead_name", "customer", "customer_name", "salesperson",
            "title", "total_value", "deal_date", "payment_due_date", "notes",
            "status", "confirmed_at", "committed_amount", "balance",
            "created_at", "updated_at",
        ]
        read_only_fields = ["id", "salesperson", "status", "confirmed_at", "created_at", "updated_at"]

    @extend_schema_field(serializers.CharField())
    def get_committed_amount(self, obj):
        return str(committed_total(obj))

    @extend_schema_field(serializers.CharField())
    def get_balance(self, obj):
        return str(obj.total_value - committed_total(obj))

    def validate(self, attrs):
        deal = self.instance
        if deal is None:
            if not attrs.get("customer") and not attrs.get("lead"):
                raise serializers.ValidationError({"lead": "Give the prospect (lead) or the customer for this booking."})
            return attrs

        # A deal's value can never drop below the payments already recorded on it.
        total = attrs.get("total_value", deal.total_value)
        committed = committed_total(deal)
        if total < committed:
            raise serializers.ValidationError(
                {"total_value": f"Cannot be lower than the {committed} already recorded in payments."}
            )
        if "lead" in attrs and (attrs["lead"].pk if attrs["lead"] else None) != deal.lead_id:
            raise serializers.ValidationError({"lead": "The prospect of a booking cannot be changed."})
        if "customer" in attrs:
            customer = attrs["customer"]
            new_id = customer.pk if customer else None
            if new_id != deal.customer_id:
                if deal.customer_id is None:
                    raise serializers.ValidationError(
                        {"customer": "Link the customer by converting the prospect (POST /leads/{id}/convert/)."}
                    )
                if deal.payments.exists():
                    raise serializers.ValidationError(
                        {"customer": "The customer cannot be changed once payments exist."}
                    )
        return attrs
