from django.utils import timezone
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.customers.serializers import CustomerSerializer

from .deal_serializers import DealSerializer as DealSchemaRef
from .models import FollowUp, LeadStatusEvent, ProspectInteraction
from .serializers import LeadSerializer as LeadSchemaRef


class InteractionSerializer(serializers.ModelSerializer):
    """Read shape. `user` = who logged it."""

    class Meta:
        model = ProspectInteraction
        fields = [
            "id", "lead", "user", "occurred_at", "method", "response", "outcome", "notes",
            "corrects", "created_at",
        ]
        read_only_fields = fields


class InteractionCreateSerializer(serializers.Serializer):
    occurred_at = serializers.DateTimeField(required=False)  # defaults to "now"
    method = serializers.ChoiceField(choices=ProspectInteraction.Method.choices, default="call")
    response = serializers.CharField(max_length=4000)
    outcome = serializers.ChoiceField(choices=ProspectInteraction.Outcome.choices, default="other")
    notes = serializers.CharField(required=False, allow_blank=True, default="", max_length=4000)
    next_followup_at = serializers.DateTimeField(required=False, allow_null=True, default=None)
    corrects = serializers.UUIDField(required=False, allow_null=True, default=None)

    def validate(self, attrs):
        attrs.setdefault("occurred_at", timezone.now())
        return attrs


class FollowUpSerializer(serializers.ModelSerializer):
    lead_name = serializers.CharField(source="lead.name", read_only=True)
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = FollowUp
        fields = [
            "id", "lead", "lead_name", "assigned_to", "due_at", "status", "is_overdue",
            "created_from", "completed_at", "completed_by", "completion_interaction", "created_at",
        ]
        read_only_fields = fields

    @extend_schema_field(serializers.BooleanField())
    def get_is_overdue(self, obj):
        return obj.status == FollowUp.Status.PENDING and obj.due_at < timezone.now()


class FollowUpCompleteSerializer(serializers.Serializer):
    interaction = serializers.UUIDField(required=False, allow_null=True, default=None)


class StatusEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = LeadStatusEvent
        fields = ["id", "lead", "from_status", "to_status", "actor", "reason", "created_at"]
        read_only_fields = fields


class ConvertSerializer(serializers.Serializer):
    deal = serializers.UUIDField()
    customer = serializers.UUIDField(required=False, allow_null=True, default=None)  # reuse this customer
    allow_duplicate = serializers.BooleanField(required=False, default=False)
    # Optional overrides for the NEW customer; anything left out is copied from the prospect.
    name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    phone = serializers.CharField(max_length=30, required=False, allow_blank=True)
    company_name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    gst_number = serializers.CharField(max_length=20, required=False, allow_blank=True)
    address = serializers.CharField(required=False, allow_blank=True)
    notes = serializers.CharField(required=False, allow_blank=True)


class ConvertResultSerializer(serializers.Serializer):
    """Documentation shape of the convert response; the view fills it from plain objects."""

    lead = serializers.SerializerMethodField()
    deal = serializers.SerializerMethodField()
    customer = serializers.SerializerMethodField()
    customer_created = serializers.BooleanField()
    already_converted = serializers.BooleanField()

    @extend_schema_field(LeadSchemaRef)
    def get_lead(self, obj):
        from .serializers import LeadSerializer
        return LeadSerializer(obj["lead"]).data

    @extend_schema_field(DealSchemaRef)
    def get_deal(self, obj):
        from .deal_serializers import DealSerializer
        return DealSerializer(obj["deal"]).data

    @extend_schema_field(CustomerSerializer)
    def get_customer(self, obj):
        return CustomerSerializer(obj["customer"]).data


class InteractionCreatedSerializer(serializers.Serializer):
    """Shape of the 201 response when an interaction is logged (documentation only)."""

    interaction = InteractionSerializer()
    followup = FollowUpSerializer(allow_null=True)
