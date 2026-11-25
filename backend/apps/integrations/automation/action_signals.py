"""Refresh automation projections after committed Sales changes; never change Sales records."""
import logging
from django.db import transaction
from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from apps.sales.models import FollowUp

logger = logging.getLogger(__name__)


@receiver([post_save, post_delete], sender=FollowUp, dispatch_uid="automation_followup_projection")
def followup_changed(sender, instance, **kwargs):
    if kwargs.get("raw"):
        return
    org_id = instance.organization_id
    def refresh():
        from .action_services import reconcile_organization
        from apps.core.tenancy import tenant_context
        try:
            with tenant_context(org_id):
                reconcile_organization(org_id)
        except Exception:
            # A failed projection cannot turn a committed business operation into a failed response.
            # The scheduled sweep repairs it. Do not log customer content or exception payloads.
            logger.warning("Follow-up automation deferred to the next scheduled sweep")
    transaction.on_commit(refresh)
