import json

from apps.core.tenancy import get_current_org_id

from .models import AuditLog


def _client_ip(request):
    if request is None:
        return None
    fwd = request.META.get("HTTP_X_FORWARDED_FOR")
    return fwd.split(",")[0].strip() if fwd else request.META.get("REMOTE_ADDR")


def log_action(
    *, action, request=None, instance=None, org_id=None, actor=None, resource_type="", resource_id="", changes=None
):
    """Write one audit row. Call inside the same transaction as the change it describes."""
    if instance is not None:
        resource_type = resource_type or instance._meta.model_name
        resource_id = resource_id or str(instance.pk)
    if (
        actor is None
        and request is not None
        and getattr(request, "user", None) is not None
        and request.user.is_authenticated
    ):
        actor = request.user
    safe_changes = json.loads(json.dumps(changes or {}, default=str))
    return AuditLog.objects.create(
        organization_id=org_id or get_current_org_id(),
        actor=actor,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        changes=safe_changes,
        ip_address=_client_ip(request),
        user_agent=(request.META.get("HTTP_USER_AGENT", "")[:300] if request is not None else ""),
        request_id=getattr(request, "request_id", "") if request is not None else "",
    )
