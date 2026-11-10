from django.core.exceptions import ValidationError
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication

from apps.core.tenancy import set_current_org
from apps.organizations.models import Membership, Organization


class TenantJWTAuthentication(JWTAuthentication):
    """JWT auth + tenant binding.

    After the token is verified we re-check, on EVERY request, that the user still has an
    active membership in the org named in the token. So removing a user or changing a role
    takes effect immediately, not after the token expires.
    """

    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        user, token = result

        org_id = token.get("org_id")
        if not org_id:
            raise AuthenticationFailed("Token has no organization context.")
        try:
            membership = (
                Membership.objects.select_related("organization")
                .filter(
                    user=user,
                    organization_id=org_id,
                    is_active=True,
                    organization__status=Organization.Status.ACTIVE,
                )
                .first()
            )
        except (ValueError, ValidationError):
            membership = None
        if membership is None:
            raise AuthenticationFailed("No active membership in this organization.")

        request.membership = membership
        set_current_org(membership.organization_id)
        return user, token
