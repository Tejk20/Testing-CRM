from django.core.management.base import BaseCommand

from apps.licensing.models import Plan

PLANS = [
    ("trial", "Free Trial", 0, 0, 3, ["crm"]),
    ("starter", "Starter", 999, 9990, 5, ["crm"]),
    ("business", "Business", 2999, 29990, 25, ["crm", "finance"]),
    ("enterprise", "Enterprise", 7999, 79990, 100, ["crm", "finance", "analytics", "automation"]),
]


class Command(BaseCommand):
    help = "Create/update the default pricing plans (placeholder prices - finalise with the CEO)."

    def handle(self, *args, **options):
        for code, name, monthly, yearly, seats, modules in PLANS:
            Plan.objects.update_or_create(
                code=code,
                defaults=dict(name=name, price_monthly=monthly, price_yearly=yearly, max_seats=seats, modules=modules),
            )
        self.stdout.write(self.style.SUCCESS(f"Seeded {len(PLANS)} plans"))
