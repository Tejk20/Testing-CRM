"""One synchronization pass, suitable for a scheduler; never sends email."""
from django.core.management.base import BaseCommand
from rest_framework.exceptions import APIException

from apps.core.tenancy import tenant_context
from apps.integrations.automation.mail_services import sync
from apps.integrations.models import AutomationMailbox
from apps.organizations.models import Membership


class Command(BaseCommand):
    help = "Synchronize connected user inboxes once. Run periodically with an external scheduler. Never sends email."

    def handle(self, *args, **options):
        counts = {"synced": 0, "skipped": 0, "failed": 0}
        for mailbox in AutomationMailbox.objects.filter(status="connected").iterator(chunk_size=100):
            member = Membership.objects.filter(organization_id=mailbox.organization_id, user_id=mailbox.user_id,
                                                is_active=True, user__is_active=True).first()
            if not member:
                counts["skipped"] += 1
                continue
            with tenant_context(mailbox.organization_id):
                try:
                    sync(member)
                    counts["synced"] += 1
                except APIException as exc:
                    counts["skipped" if exc.status_code in {403, 409} else "failed"] += 1
        self.stdout.write("Inbox sync: " + ", ".join(f"{key}={value}" for key, value in counts.items()))
