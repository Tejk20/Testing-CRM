"""Synthetic fixtures restricted to an in-memory SQLite test/demo database."""
from datetime import date, timedelta
from types import SimpleNamespace

from django.db import connection
from django.utils import timezone

from apps.accounts.models import User
from apps.customers.models import Customer
from apps.finance.models import DealPayment
from apps.licensing.models import License, Plan
from apps.organizations.models import Membership, Organization
from apps.sales.models import Deal, FollowUp, Lead


def seed_synthetic_workspace():
    if connection.vendor != "sqlite" or "memory" not in str(connection.settings_dict["NAME"]):
        raise RuntimeError("Synthetic workspace fixtures require an in-memory database.")
    now = timezone.now()
    org = Organization.objects.create(name="Synthetic Travel", slug="synthetic-travel")
    other = Organization.objects.create(name="Other Synthetic Company", slug="other-synthetic")
    plan = Plan.objects.create(name="Synthetic automation plan", code="synthetic-automation", max_seats=20,
                               modules=["crm", "finance", "automation"])
    for organization in (org, other):
        License.objects.create(organization=organization, plan=plan, status=License.Status.TRIAL,
                               seats=20, starts_on=date(2020, 1, 1), valid_until=date(2030, 1, 1))
    def member(key, role, organization=org):
        user = User.objects.create_user(email=f"{key}@example.test", full_name=f"Synthetic {key}")
        membership = Membership.objects.create(user=user, organization=organization, role=role)
        return SimpleNamespace(user=user, membership=membership)
    people = {key: member(key, role) for key, role in (
        ("ceo", "ceo"), ("admin", "admin"), ("sales_a", "sales"), ("sales_b", "sales"),
        ("accounts", "accounts"), ("operations", "operations"),
    )}
    people["other_ceo"] = member("other_ceo", "ceo", other)
    contact = Customer.all_objects.create(organization=org, name="Synthetic customer", email="customer@example.test")
    unrelated_contact = Customer.all_objects.create(organization=org, name="Unassigned customer", email="unassigned@example.test")
    lead_a = Lead.all_objects.create(organization=org, name="Synthetic prospect A", email="prospect-a@example.test",
                                     assigned_to=people["sales_a"].user, customer=contact)
    lead_b = Lead.all_objects.create(organization=org, name="Synthetic prospect B", email="prospect-b@example.test",
                                     assigned_to=people["sales_b"].user, status=Lead.Status.CONTACTED)
    unassigned = Lead.all_objects.create(organization=org, name="Unassigned prospect", email="")
    Lead.all_objects.create(organization=org, name="Won prospect", status=Lead.Status.WON,
                            assigned_to=people["sales_a"].user)
    other_lead = Lead.all_objects.create(organization=other, name="Other tenant prospect", email="other@example.test",
                                         assigned_to=people["other_ceo"].user)
    follow_a = FollowUp.all_objects.create(organization=org, lead=lead_a, assigned_to=people["sales_a"].user,
                                           due_at=now - timedelta(hours=3))
    follow_b = FollowUp.all_objects.create(organization=org, lead=lead_b, assigned_to=people["sales_b"].user,
                                           due_at=now + timedelta(days=2))
    FollowUp.all_objects.create(organization=org, lead=lead_a, assigned_to=people["sales_a"].user,
                                due_at=now - timedelta(days=2), status=FollowUp.Status.COMPLETED)
    FollowUp.all_objects.create(organization=other, lead=other_lead, assigned_to=people["other_ceo"].user,
                                due_at=now - timedelta(days=1))
    for person, lead in ((people["sales_a"], lead_a), (people["sales_b"], lead_b)):
        Deal.all_objects.create(organization=org, lead=lead, salesperson=person.user, title="Synthetic draft booking",
                                 total_value="100.00", deal_date=now.date())
    payments = []
    for person, lead, status in ((people["sales_a"], lead_a, DealPayment.Status.PENDING),
                                  (people["sales_b"], lead_b, DealPayment.Status.VERIFIED)):
        deal = Deal.all_objects.create(organization=org, lead=lead, salesperson=person.user,
                                      title="Synthetic confirmed booking", total_value="100.00",
                                      deal_date=now.date(), status=Deal.Status.CONFIRMED)
        payments.append(DealPayment.all_objects.create(organization=org, deal=deal, amount="10.00",
                                                       received_on=now.date(), payment_mode="CASH", status=status))
    return SimpleNamespace(org=org, other=other, plan=plan, people=people, contact=contact,
                           unrelated_contact=unrelated_contact, lead_a=lead_a, lead_b=lead_b,
                           other_lead=other_lead, unassigned=unassigned,
                           follow_a=follow_a, follow_b=follow_b, payments=payments)
