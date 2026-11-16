from django.db import migrations

from apps.customers.normalize import normalize_phone


def backfill(apps, schema_editor):
    Customer = apps.get_model("customers", "Customer")
    manager = Customer._default_manager  # includes soft-deleted rows and every organization
    for customer in manager.exclude(phone="").iterator():
        customer.phone_normalized = normalize_phone(customer.phone)
        customer.save(update_fields=["phone_normalized"])


class Migration(migrations.Migration):
    dependencies = [("customers", "0002_customer_phone_normalized")]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
