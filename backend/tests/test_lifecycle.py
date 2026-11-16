"""Prospect lifecycle: interactions, follow-ups, status history, bookings, conversion, duplicates,
plus the payment guards that depend on a linked customer."""

from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.core.tenancy import tenant_context
from apps.customers.models import Customer
from apps.licensing.models import License, Plan
from apps.organizations.models import Membership
from apps.rbac.roles import Role

PASSWORD = "Str0ng-Pass-123!"


class LifecycleBase(APITestCase):
    def setUp(self):
        cache.clear()
        res = self.client.post(
            "/api/v1/auth/register-organization/",
            {"organization_name": "Acme", "full_name": "Owner", "email": "ceo@acme.test", "password": PASSWORD},
            format="json",
        )
        data = res.json()["data"]
        self.org_id = data["organization"]["id"]
        self.ceo = self.auth(data["tokens"]["access"])
        # business plan so the payment (finance) module is licensed too
        plan, _ = Plan.objects.update_or_create(
            code="business", defaults={"name": "Business", "max_seats": 25, "modules": ["crm", "finance"]}
        )
        License.objects.filter(organization_id=self.org_id).update(plan=plan)
        self.sales = self.member("sales@acme.test", Role.SALES)
        self.sales2 = self.member("sales2@acme.test", Role.SALES)
        self.acc1 = self.member("acc1@acme.test", Role.ACCOUNTS)
        self.acc2 = self.member("acc2@acme.test", Role.ACCOUNTS)
        self.ops = self.member("ops@acme.test", Role.OPERATIONS)

    def auth(self, access):
        c = APIClient()
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        return c

    def member(self, email, role):
        user = User.objects.create_user(email=email, password=PASSWORD, full_name=email)
        Membership.objects.create(user=user, organization_id=self.org_id, role=role)
        token = self.client.post("/api/v1/auth/login/", {"email": email, "password": PASSWORD}, format="json")
        assert token.status_code == 200, token.content
        c = self.auth(token.json()["data"]["tokens"]["access"])
        return type("M", (), {"user": user, "api": c})

    def data(self, res):
        return res.json()["data"]

    def new_lead(self, api=None, **kw):
        body = {"name": "Ravi Kumar", "email": "ravi@x.test", "phone": "+91 98765 43210", "source": "website"}
        body.update(kw)
        res = (api or self.sales.api).post("/api/v1/leads/", body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return self.data(res)

    def new_deal(self, lead_id, api=None, **kw):
        body = {"lead": lead_id, "title": "Goa trip", "total_value": "100000.00", "deal_date": str(date.today())}
        body.update(kw)
        res = (api or self.sales.api).post("/api/v1/deals/", body, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return self.data(res)

    def confirmed_deal(self, lead_id, **kw):
        deal = self.new_deal(lead_id, **kw)
        res = self.sales.api.post(f"/api/v1/deals/{deal['id']}/confirm/")
        self.assertEqual(res.status_code, 200, res.content)
        return self.data(res)


class InteractionTests(LifecycleBase):
    def test_log_more_than_three_interactions_and_list_in_order(self):
        lead = self.new_lead()
        base = timezone.now() - timedelta(days=10)
        for i in range(5):
            res = self.sales.api.post(
                f"/api/v1/leads/{lead['id']}/interactions/",
                {"occurred_at": (base + timedelta(days=i)).isoformat(), "response": f"call {i}", "method": "call"},
                format="json",
            )
            self.assertEqual(res.status_code, 201, res.content)
        res = self.sales.api.get(f"/api/v1/leads/{lead['id']}/interactions/")
        self.assertEqual(res.status_code, 200)
        rows = self.data(res)["results"] if "results" in self.data(res) else self.data(res)
        self.assertEqual(len(rows), 5)
        self.assertEqual(rows[0]["response"], "call 4")  # newest first

    def test_interactions_are_append_only(self):
        lead = self.new_lead()
        url = f"/api/v1/leads/{lead['id']}/interactions/"
        self.sales.api.post(url, {"response": "hello"}, format="json")
        item = self.data(self.sales.api.get(url))["results"][0]
        self.assertIn(self.sales.api.put(f"{url}{item['id']}/", {}, format="json").status_code, (404, 405))
        self.assertIn(self.sales.api.delete(f"{url}{item['id']}/").status_code, (404, 405))

    def test_correction_references_old_entry(self):
        lead = self.new_lead()
        url = f"/api/v1/leads/{lead['id']}/interactions/"
        first = self.data(self.sales.api.post(url, {"response": "said yes"}, format="json"))["interaction"]
        res = self.sales.api.post(url, {"response": "actually said maybe", "corrects": first["id"]}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(self.data(res)["interaction"]["corrects"], first["id"])

    def test_validation(self):
        lead = self.new_lead()
        url = f"/api/v1/leads/{lead['id']}/interactions/"
        future = (timezone.now() + timedelta(days=2)).isoformat()
        self.assertEqual(self.sales.api.post(url, {"response": "x", "occurred_at": future}, format="json").status_code, 400)
        self.assertEqual(self.sales.api.post(url, {"response": "   "}, format="json").status_code, 400)
        past = (timezone.now() - timedelta(hours=2)).isoformat()
        before = (timezone.now() - timedelta(hours=3)).isoformat()
        bad = {"response": "x", "occurred_at": past, "next_followup_at": before}
        self.assertEqual(self.sales.api.post(url, bad, format="json").status_code, 400)

    def test_permissions(self):
        lead = self.new_lead()
        url = f"/api/v1/leads/{lead['id']}/interactions/"
        self.assertEqual(self.ops.api.get(url).status_code, 403)
        self.assertEqual(self.acc1.api.get(url).status_code, 403)
        self.assertEqual(self.ceo.get(url).status_code, 200)  # CEO can read
        self.assertEqual(self.ceo.post(url, {"response": "x"}, format="json").status_code, 403)  # but not log

    def test_cannot_log_on_prospect_assigned_to_someone_else(self):
        lead = self.new_lead(assigned_to=str(self.sales2.user.id))
        url = f"/api/v1/leads/{lead['id']}/interactions/"
        self.assertEqual(self.sales.api.post(url, {"response": "x"}, format="json").status_code, 403)
        self.assertEqual(self.sales2.api.post(url, {"response": "x"}, format="json").status_code, 201)

    def test_other_tenant_gets_404(self):
        lead = self.new_lead()
        other = self.client.post(
            "/api/v1/auth/register-organization/",
            {"organization_name": "Other", "full_name": "O", "email": "o@other.test", "password": PASSWORD},
            format="json",
        ).json()["data"]["tokens"]["access"]
        self.assertEqual(self.auth(other).get(f"/api/v1/leads/{lead['id']}/interactions/").status_code, 404)


class FollowUpTests(LifecycleBase):
    def schedule(self, lead, due):
        res = self.sales.api.post(
            f"/api/v1/leads/{lead['id']}/interactions/",
            {"response": "call back later", "next_followup_at": due.isoformat()}, format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        return self.data(res)["followup"]

    def test_followup_created_listed_and_completed_once(self):
        lead = self.new_lead()
        fu = self.schedule(lead, timezone.now() + timedelta(days=1))
        self.assertEqual(fu["status"], "pending")
        listed = self.data(self.sales.api.get("/api/v1/followups/?status=pending"))["results"]
        self.assertEqual([f["id"] for f in listed], [fu["id"]])
        done = self.sales.api.post(f"/api/v1/followups/{fu['id']}/complete/", {}, format="json")
        self.assertEqual(done.status_code, 200, done.content)
        self.assertEqual(self.data(done)["status"], "completed")
        again = self.sales.api.post(f"/api/v1/followups/{fu['id']}/complete/", {}, format="json")
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["error"]["code"], "CONFLICT")

    def test_overdue_filter_and_flag(self):
        lead = self.new_lead()
        past_call = timezone.now() - timedelta(days=3)
        res = self.sales.api.post(
            f"/api/v1/leads/{lead['id']}/interactions/",
            {"response": "x", "occurred_at": (past_call - timedelta(days=1)).isoformat(),
             "next_followup_at": past_call.isoformat()}, format="json",
        )
        self.assertEqual(res.status_code, 201)
        rows = self.data(self.sales.api.get("/api/v1/followups/?overdue=true"))["results"]
        self.assertEqual(len(rows), 1)
        self.assertTrue(rows[0]["is_overdue"])

    def test_sales_only_see_their_own_followups(self):
        lead = self.new_lead()
        self.schedule(lead, timezone.now() + timedelta(days=1))
        self.assertEqual(self.data(self.sales2.api.get("/api/v1/followups/"))["count"], 0)
        self.assertEqual(self.data(self.ceo.get("/api/v1/followups/"))["count"], 1)

    def test_cannot_complete_someone_elses_followup(self):
        lead = self.new_lead()
        fu = self.schedule(lead, timezone.now() + timedelta(days=1))
        self.assertEqual(self.sales2.api.post(f"/api/v1/followups/{fu['id']}/complete/").status_code, 404)


class StatusHistoryTests(LifecycleBase):
    def test_creation_and_changes_are_recorded(self):
        lead = self.new_lead()
        self.sales.api.patch(f"/api/v1/leads/{lead['id']}/", {"status": "contacted"}, format="json")
        self.sales.api.patch(f"/api/v1/leads/{lead['id']}/", {"name": "Ravi K"}, format="json")  # no status change
        rows = self.data(self.sales.api.get(f"/api/v1/leads/{lead['id']}/status-history/"))["results"]
        self.assertEqual([(r["from_status"], r["to_status"]) for r in rows], [("", "new"), ("new", "contacted")])


class LeadSearchTests(LifecycleBase):
    def test_filters(self):
        a = self.new_lead(name="Asha Rao", email="asha@x.test", phone="111222333")
        self.new_lead(name="Bala", email="bala@x.test", phone="444555666", assigned_to=str(self.sales2.user.id))
        res = lambda q: self.data(self.ceo.get(f"/api/v1/leads/?{q}"))["results"]
        self.assertEqual([r["id"] for r in res("search=asha")], [a["id"]])
        self.assertEqual(len(res(f"assigned_to={self.sales2.user.id}")), 1)
        self.assertEqual(len(res("created_from=2000-01-01&created_to=2999-01-01")), 2)
        self.assertEqual(self.ceo.get("/api/v1/leads/?created_from=nope").status_code, 400)


class BookingTests(LifecycleBase):
    def test_booking_before_customer_exists(self):
        lead = self.new_lead()
        deal = self.new_deal(lead["id"])
        self.assertIsNone(deal["customer"])
        self.assertEqual(deal["status"], "DRAFT")
        self.assertEqual(deal["balance"], "100000.00")
        confirmed = self.data(self.sales.api.post(f"/api/v1/deals/{deal['id']}/confirm/"))
        self.assertEqual(confirmed["status"], "CONFIRMED")
        again = self.sales.api.post(f"/api/v1/deals/{deal['id']}/confirm/")  # safe to repeat
        self.assertEqual(again.status_code, 200)
        self.assertEqual(self.data(again)["confirmed_at"], confirmed["confirmed_at"])

    def test_needs_lead_or_customer(self):
        res = self.sales.api.post(
            "/api/v1/deals/", {"title": "x", "total_value": "10", "deal_date": str(date.today())}, format="json"
        )
        self.assertEqual(res.status_code, 400)

    def test_cannot_link_customer_by_patch_before_conversion(self):
        lead = self.new_lead()
        deal = self.new_deal(lead["id"])
        cust = self.data(self.sales.api.post("/api/v1/customers/", {"name": "C"}, format="json"))
        res = self.sales.api.patch(f"/api/v1/deals/{deal['id']}/", {"customer": cust["id"]}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_deals_are_licensed_under_crm(self):  # regression: used to be "sales" -> always 403
        License.objects.filter(organization_id=self.org_id).update(
            plan=Plan.objects.get(code="business")
        )
        self.assertEqual(self.sales.api.get("/api/v1/deals/").status_code, 200)

    def test_other_salesperson_cannot_book_or_confirm(self):
        lead = self.new_lead(assigned_to=str(self.sales.user.id))
        res = self.sales2.api.post(
            "/api/v1/deals/", {"lead": lead["id"], "title": "x", "total_value": "10", "deal_date": str(date.today())},
            format="json",
        )
        self.assertEqual(res.status_code, 403)
        deal = self.new_deal(lead["id"])
        self.assertEqual(self.sales2.api.post(f"/api/v1/deals/{deal['id']}/confirm/").status_code, 404)


class ConversionTests(LifecycleBase):
    def convert(self, lead_id, deal_id, **extra):
        return self.sales.api.post(f"/api/v1/leads/{lead_id}/convert/", {"deal": deal_id, **extra}, format="json")

    def test_convert_creates_customer_links_everything_and_marks_won(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        res = self.convert(lead["id"], deal["id"])
        self.assertEqual(res.status_code, 200, res.content)
        out = self.data(res)
        self.assertTrue(out["customer_created"])
        self.assertFalse(out["already_converted"])
        self.assertEqual(out["lead"]["customer"], out["customer"]["id"])
        self.assertEqual(out["deal"]["customer"], out["customer"]["id"])
        self.assertEqual(out["lead"]["status"], "won")
        self.assertEqual(out["customer"]["name"], "Ravi Kumar")
        hist = self.data(self.sales.api.get(f"/api/v1/leads/{lead['id']}/status-history/"))["results"]
        self.assertEqual(hist[-1]["to_status"], "won")
        self.assertTrue(AuditLog.objects.filter(action="lead.converted").exists())

    def test_replay_returns_same_customer_and_writes_nothing(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        first = self.data(self.convert(lead["id"], deal["id"]))
        n_customers = Customer.all_objects.count()
        n_audit = AuditLog.objects.filter(action="lead.converted").count()
        second = self.data(self.convert(lead["id"], deal["id"]))
        self.assertTrue(second["already_converted"])
        self.assertEqual(second["customer"]["id"], first["customer"]["id"])
        self.assertEqual(Customer.all_objects.count(), n_customers)
        self.assertEqual(AuditLog.objects.filter(action="lead.converted").count(), n_audit)

    def test_requires_confirmed_booking_of_same_prospect(self):
        lead, other = self.new_lead(), self.new_lead(name="Other", email="o@x.test", phone="9000000001")
        draft = self.new_deal(lead["id"])
        self.assertEqual(self.convert(lead["id"], draft["id"]).status_code, 400)
        confirmed_other = self.confirmed_deal(other["id"])
        self.assertEqual(self.convert(lead["id"], confirmed_other["id"]).status_code, 400)

    def test_duplicate_candidates_block_then_reuse_or_override(self):
        existing = self.data(self.sales.api.post(
            "/api/v1/customers/", {"name": "R Kumar", "email": "RAVI@x.test", "phone": "09876543210"}, format="json"))
        lead = self.new_lead()  # same email (different case) and same phone (different format)
        deal = self.confirmed_deal(lead["id"])
        res = self.convert(lead["id"], deal["id"])
        self.assertEqual(res.status_code, 409)
        err = res.json()["error"]
        self.assertEqual(err["code"], "DUPLICATE_CANDIDATES")
        self.assertEqual(err["details"]["candidates"][0]["id"], existing["id"])
        self.assertEqual(err["details"]["candidates"][0]["strength"], "strong")
        # reuse
        reused = self.data(self.convert(lead["id"], deal["id"], customer=existing["id"]))
        self.assertEqual(reused["customer"]["id"], existing["id"])
        self.assertFalse(reused["customer_created"])

    def test_explicit_override_creates_second_customer(self):
        self.sales.api.post("/api/v1/customers/", {"name": "Dup", "email": "ravi@x.test"}, format="json")
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        res = self.convert(lead["id"], deal["id"], allow_duplicate=True)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(self.data(res)["customer_created"])

    def test_same_name_only_is_a_warning_not_a_block(self):
        self.sales.api.post("/api/v1/customers/", {"name": "ravi kumar", "email": "different@x.test"}, format="json")
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        self.assertEqual(self.convert(lead["id"], deal["id"]).status_code, 200)

    def test_conflicting_existing_customer_is_409(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        self.convert(lead["id"], deal["id"])
        other = self.data(self.sales.api.post("/api/v1/customers/", {"name": "Someone Else"}, format="json"))
        res = self.convert(lead["id"], deal["id"], customer=other["id"])
        self.assertEqual(res.status_code, 409)

    def test_cannot_use_other_tenants_customer(self):
        other_token = self.client.post(
            "/api/v1/auth/register-organization/",
            {"organization_name": "Other", "full_name": "O", "email": "o@other.test", "password": PASSWORD},
            format="json",
        ).json()["data"]["tokens"]["access"]
        foreign = self.data(self.auth(other_token).post("/api/v1/customers/", {"name": "Foreign"}, format="json"))
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        self.assertEqual(self.convert(lead["id"], deal["id"], customer=foreign["id"]).status_code, 400)

    def test_rolls_back_completely_if_audit_fails(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        before = Customer.all_objects.count()
        with mock.patch("apps.sales.services.log_action", side_effect=RuntimeError("audit down")):
            res = self.convert(lead["id"], deal["id"])
        self.assertEqual(res.status_code, 500)
        self.assertEqual(Customer.all_objects.count(), before)
        with tenant_context(self.org_id):
            from apps.sales.models import Deal, Lead
            self.assertIsNone(Lead.objects.get(pk=lead["id"]).customer_id)
            self.assertIsNone(Deal.objects.get(pk=deal["id"]).customer_id)

    def test_only_sales_can_convert(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        res = self.ceo.post(f"/api/v1/leads/{lead['id']}/convert/", {"deal": deal["id"]}, format="json")
        self.assertEqual(res.status_code, 403)


class DuplicateEndpointTests(LifecycleBase):
    def test_search_normalizes_email_and_phone(self):
        c = self.data(self.sales.api.post(
            "/api/v1/customers/", {"name": "Meera", "email": "Meera@X.test", "phone": "+91-98 7654 3210"}, format="json"))
        res = self.data(self.sales.api.get("/api/v1/customers/duplicates/?email=meera@x.test&phone=9876543210"))
        self.assertEqual(res["candidates"][0]["id"], c["id"])
        self.assertTrue(res["has_strong_match"])
        none = self.data(self.sales.api.get("/api/v1/customers/duplicates/"))
        self.assertEqual(none["candidates"], [])
        self.assertEqual(self.ops.api.get("/api/v1/customers/duplicates/?name=x").status_code, 200)  # customers:read


class PaymentGuardTests(LifecycleBase):
    def pay(self, deal_id, **kw):
        body = {"deal": deal_id, "amount": "1000", "payment_mode": "UPI", "reference_number": "UTR1",
                "received_on": str(date.today())}
        body.update(kw)
        return self.sales.api.post("/api/v1/deal-payments/", body, format="json")

    def test_payments_blocked_until_customer_linked_then_allowed(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        self.assertEqual(self.pay(deal["id"]).status_code, 400)
        self.sales.api.post(f"/api/v1/leads/{lead['id']}/convert/", {"deal": deal["id"]}, format="json")
        res = self.pay(deal["id"])
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(self.data(res)["status"], "DRAFT")

    def test_self_reject_is_denied_after_role_promotion(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        self.sales.api.post(f"/api/v1/leads/{lead['id']}/convert/", {"deal": deal["id"]}, format="json")
        pay = self.data(self.pay(deal["id"]))
        self.sales.api.post(f"/api/v1/deal-payments/{pay['id']}/submit/")
        # the salesperson is later promoted to Accounts and tries to reject their own submission
        Membership.objects.filter(user=self.sales.user, organization_id=self.org_id).update(role=Role.ACCOUNTS)
        res = self.sales.api.post(f"/api/v1/deal-payments/{pay['id']}/reject/", {"reason": "nope"}, format="json")
        self.assertEqual(res.status_code, 403, res.content)
        # an independent accountant can still reject
        ok = self.acc1.api.post(f"/api/v1/deal-payments/{pay['id']}/reject/", {"reason": "bad ref"}, format="json")
        self.assertEqual(ok.status_code, 200, ok.content)

    def test_full_two_stage_flow_over_http(self):
        lead = self.new_lead()
        deal = self.confirmed_deal(lead["id"])
        self.sales.api.post(f"/api/v1/leads/{lead['id']}/convert/", {"deal": deal["id"]}, format="json")
        pay = self.data(self.pay(deal["id"]))
        self.sales.api.post(f"/api/v1/deal-payments/{pay['id']}/submit/")
        self.assertEqual(self.data(self.acc1.api.post(f"/api/v1/deal-payments/{pay['id']}/verify/", {}, format="json"))["status"], "VERIFIED")
        same = self.acc1.api.post(f"/api/v1/deal-payments/{pay['id']}/approve/", {}, format="json")
        self.assertEqual(same.status_code, 403)  # verifier cannot approve
        ok = self.acc2.api.post(f"/api/v1/deal-payments/{pay['id']}/approve/", {}, format="json")
        self.assertEqual(self.data(ok)["status"], "APPROVED")
        eligible = self.data(self.acc2.api.get("/api/v1/deal-payments/invoice-eligible/"))["results"]
        self.assertEqual(len(eligible), 1)
        hist = self.data(self.acc2.api.get(f"/api/v1/deal-payments/{pay['id']}/history/"))
        self.assertEqual([h["action"] for h in hist][-1], "payment.approved")
        d = self.data(self.sales.api.get(f"/api/v1/deals/{deal['id']}/"))
        self.assertEqual(d["balance"], "99000.00")


class AtomicAuditTests(LifecycleBase):
    def test_generic_create_rolls_back_when_audit_fails(self):
        before = Customer.all_objects.count()
        with mock.patch("apps.core.viewsets.log_action", side_effect=RuntimeError("audit down")):
            res = self.sales.api.post("/api/v1/customers/", {"name": "Ghost"}, format="json")
        self.assertEqual(res.status_code, 500)
        self.assertEqual(Customer.all_objects.count(), before)
