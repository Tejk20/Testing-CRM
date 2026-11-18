from rest_framework import serializers

from apps.core.tenancy import get_current_org_id
from apps.customers.models import Customer
from apps.organizations.models import Membership

from .models import Lead


class LeadSerializer(serializers.ModelSerializer):
    class Meta:
        model = Lead
        fields = [
            "id",
            "name",
            "email",
            "phone",
            "source",
            "status",
            "estimated_value",
            "assigned_to",
            "customer",
            "converted_at",
            "converted_by",
            "converted_deal",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "converted_at", "converted_by", "converted_deal", "created_at", "updated_at"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Related-object choices must come from the CURRENT tenant only (prevents cross-tenant references).
        if "customer" in self.fields:
            self.fields["customer"].queryset = Customer.objects.all()

    def validate_assigned_to(self, user):
        if (
            user is not None
            and not Membership.objects.filter(user=user, organization_id=get_current_org_id(), is_active=True).exists()
        ):
            raise serializers.ValidationError("This user is not a member of your organization.")
        return user
