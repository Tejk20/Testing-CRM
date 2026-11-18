from apps.rbac.roles import Role

from .models import Deal


def deals_visible_to(membership):
    """Deals this user may see. Sales see only their own."""
    qs = Deal.objects.select_related("customer")
    if membership.role == Role.SALES.value:
        return qs.filter(salesperson_id=membership.user_id)
    if membership.role in (Role.ACCOUNTS.value, Role.ADMIN.value, Role.CEO.value):
        return qs
    return qs.none()