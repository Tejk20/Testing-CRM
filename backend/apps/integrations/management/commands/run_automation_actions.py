"""Native action scheduler, isolated from mailbox and external delivery workers."""
import time
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from apps.core.tenancy import tenant_context
from apps.integrations.automation.action_services import reconcile_organization
from apps.organizations.models import Organization


class Command(BaseCommand):
    help = "Reconcile automation tasks once, or poll with --watch. Never sends email."

    def add_arguments(self, parser):
        parser.add_argument("--watch", action="store_true")
        parser.add_argument("--interval", type=int, default=60)

    def handle(self, *args, **options):
        if not 30 <= options["interval"] <= 3600:
            raise CommandError("Interval must be between 30 and 3600 seconds.")
        try:
            while True:
                close_old_connections()
                scanned = failed = 0
                for org_id in Organization.objects.filter(status="active").values_list("id", flat=True).iterator():
                    try:
                        with tenant_context(org_id):
                            result = reconcile_organization(org_id)
                        scanned += not result.get("skipped", False)
                    except Exception:
                        failed += 1
                self.stdout.write(f"Action sweep: organizations={scanned}, deferred={failed}")
                if not options["watch"]: break
                time.sleep(options["interval"])
        except KeyboardInterrupt:
            self.stdout.write("Action scheduler stopped.")
