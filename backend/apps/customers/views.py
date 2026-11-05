from apps.core.viewsets import TenantModelViewSet

from .models import Customer
from .serializers import CustomerSerializer


class CustomerViewSet(TenantModelViewSet):
    model = Customer
    serializer_class = CustomerSerializer
    rbac_resource = "customers"
    license_module = "crm"
