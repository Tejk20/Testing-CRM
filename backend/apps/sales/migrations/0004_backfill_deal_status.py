from django.db import migrations
from django.db.models import F


def confirm_existing_deals(apps, schema_editor):
    """Deals that existed before bookings had a lifecycle were already real bookings."""
    Deal = apps.get_model("sales", "Deal")
    Deal._default_manager.filter(status="DRAFT").update(status="CONFIRMED", confirmed_at=F("created_at"))


class Migration(migrations.Migration):
    dependencies = [("sales", "0003_prospect_lifecycle")]
    operations = [migrations.RunPython(confirm_existing_deals, migrations.RunPython.noop)]
