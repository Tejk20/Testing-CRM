"""Guard against dropping committed lifecycle schema through incomplete models."""
from django.apps import apps
from django.db.migrations.autodetector import MigrationAutodetector
from django.db.migrations.loader import MigrationLoader
from django.db.migrations.state import ProjectState
from django.test import SimpleTestCase, TestCase
from django.utils import timezone


class CustomerSalesMigrationConsistencyTests(SimpleTestCase):
    def test_runtime_models_match_committed_migrations(self):
        loader = MigrationLoader(None)
        changes = MigrationAutodetector(
            loader.project_state(), ProjectState.from_apps(apps)
        ).changes(graph=loader.graph, trim_to_apps={"customers", "sales"})
        self.assertEqual(changes, {}, "Unexpected schema migration; inspect before applying any removals.")

    def test_all_committed_lifecycle_models_are_registered(self):
        for name in ("FollowUp", "LeadStatusEvent", "ProspectInteraction"):
            with self.subTest(model=name):
                self.assertIsNotNone(apps.get_model("sales", name))


class ExistingLifecycleSchemaTests(TestCase):
    def test_customer_conversion_and_followup_fields_round_trip(self):
        from apps.accounts.models import User
        from apps.customers.models import Customer
        from apps.organizations.models import Organization
        from apps.sales.models import Deal, FollowUp, Lead, LeadStatusEvent, ProspectInteraction

        org = Organization.objects.create(name="Schema Test", slug="schema-test")
        user = User.objects.create_user(email="schema@example.test", password="Test-only-pass-123!")
        customer = Customer.all_objects.create(
            organization=org, name="Synthetic customer", phone="+91 98765 43210", phone_normalized="9876543210"
        )
        lead = Lead.all_objects.create(organization=org, name="Synthetic prospect")
        now = timezone.now()
        deal = Deal.all_objects.create(
            organization=org, customer=customer, lead=lead, salesperson=user,
            title="Synthetic booking", total_value="100.00", deal_date=now.date(),
            status=Deal.Status.CONFIRMED, confirmed_at=now, confirmed_by=user,
            payment_due_date=now.date(),
        )
        lead.converted_at = now
        lead.converted_by = user
        lead.converted_deal = deal
        lead.save(update_fields=["converted_at", "converted_by", "converted_deal"])
        interaction = ProspectInteraction.all_objects.create(
            organization=org, lead=lead, user=user, occurred_at=now, response="Synthetic response"
        )
        followup = FollowUp.all_objects.create(
            organization=org, lead=lead, assigned_to=user, due_at=now, created_from=interaction
        )
        event = LeadStatusEvent.all_objects.create(
            organization=org, lead=lead, actor=user, from_status="new", to_status="contacted"
        )
        for record in (customer, lead, deal, interaction, followup, event):
            record.refresh_from_db()
        self.assertEqual(customer.phone_normalized, "9876543210")
        self.assertEqual(lead.converted_deal_id, deal.id)
        self.assertEqual(deal.status, Deal.Status.CONFIRMED)
        self.assertEqual(followup.created_from_id, interaction.id)
        self.assertEqual(event.lead_id, lead.id)
