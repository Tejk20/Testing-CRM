import os

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User


class Command(BaseCommand):
    help = "Create or update one platform admin from one-time environment variables."

    def handle(self, *args, **options):
        email = os.environ.get("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
        password = os.environ.get("BOOTSTRAP_ADMIN_PASSWORD", "")
        if not email and not password:
            return
        if not email or not password:
            raise CommandError("Both BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are required.")
        user, created = User.objects.get_or_create(email=email, defaults={"full_name": "Platform Administrator"})
        user.is_active = True
        user.is_staff = True
        user.is_superuser = True
        user.set_password(password)
        user.save(update_fields=["full_name", "is_active", "is_staff", "is_superuser", "password"])
        self.stdout.write(self.style.SUCCESS(f"Platform admin {'created' if created else 'updated'}: {email}"))
