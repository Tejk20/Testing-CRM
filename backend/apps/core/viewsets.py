from django.db import transaction
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated

from apps.audit.services import log_action
from apps.licensing.permissions import HasActiveLicense
from apps.rbac.permissions import HasRBACPermission

from .tenancy import get_current_org_id


def _snapshot(instance, fields):
    out = {}
    for f in fields:
        value = getattr(instance, f, None)
        out[f] = value if isinstance(value, (int, float, bool, type(None))) else str(value)
    return out


class TenantModelViewSet(viewsets.ModelViewSet):
    """Base viewset for every tenant-scoped module.

    Subclasses set: model, serializer_class, rbac_resource, license_module.
    Gives: org scoping, license check, RBAC check, soft delete, audit log.

    NOTE: never write `queryset = Model.objects.all()` at class level - it would be
    evaluated at import time (no tenant). We build it per request instead.
    """

    model = None
    rbac_resource = None
    license_module = None
    permission_classes = [IsAuthenticated, HasActiveLicense, HasRBACPermission]

    def get_queryset(self):
        return self.model.objects.all().order_by("-created_at")

    # The change and its audit row are saved in ONE transaction: if the audit write
    # fails, the business change is rolled back too.
    @transaction.atomic
    def perform_create(self, serializer):
        obj = serializer.save(organization_id=get_current_org_id(), created_by=self.request.user)
        log_action(request=self.request, action="create", instance=obj, changes=serializer.data)

    @transaction.atomic
    def perform_update(self, serializer):
        fields = list(serializer.validated_data.keys())
        before = _snapshot(serializer.instance, fields)
        obj = serializer.save()
        after = _snapshot(obj, fields)
        log_action(request=self.request, action="update", instance=obj, changes={"before": before, "after": after})

    @transaction.atomic
    def perform_destroy(self, instance):
        instance.soft_delete()
        log_action(request=self.request, action="delete", instance=instance)
