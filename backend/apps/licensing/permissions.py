from django.core.exceptions import ObjectDoesNotExist
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import BasePermission


class HasActiveLicense(BasePermission):
    """Blocks the request if the organization has no valid license, or its plan lacks the module."""

    def has_permission(self, request, view):
        membership = getattr(request, "membership", None)
        if membership is None:
            return False
        try:
            lic = membership.organization.license
        except ObjectDoesNotExist:
            raise PermissionDenied("No license found for this organization.", code="license_missing")
        if not lic.is_valid:
            raise PermissionDenied("Your license has expired or is inactive.", code="license_expired")
        module = getattr(view, "license_module", None)
        if module and module not in lic.plan.modules:
            raise PermissionDenied(f"Your plan does not include the '{module}' module.", code="module_not_licensed")
        return True
