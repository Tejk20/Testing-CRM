from rest_framework.permissions import BasePermission

from .policy import has_permission

ACTION_MAP = {
    "list": "read",
    "retrieve": "read",
    "create": "create",
    "update": "update",
    "partial_update": "update",
    "destroy": "delete",
}


class HasRBACPermission(BasePermission):
    """Deny-by-default. A view must declare `rbac_resource` (and may add `rbac_actions` for custom actions)."""

    message = "Your role does not allow this action."

    def has_permission(self, request, view):
        resource = getattr(view, "rbac_resource", None)
        membership = getattr(request, "membership", None)
        if not resource or membership is None:
            return False
        mapping = {**ACTION_MAP, **getattr(view, "rbac_actions", {})}
        action = mapping.get(getattr(view, "action", None))
        if action is None:
            return False
        return has_permission(membership.role, resource, action)
