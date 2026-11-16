from rest_framework_simplejwt.tokens import RefreshToken


def issue_tokens(user, membership):
    """Access + refresh token carrying the organization context."""
    refresh = RefreshToken.for_user(user)
    refresh["org_id"] = str(membership.organization_id)
    refresh["role"] = membership.role  # informational only; authorization re-reads the DB
    return {"access": str(refresh.access_token), "refresh": str(refresh)}
