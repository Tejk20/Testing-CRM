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
