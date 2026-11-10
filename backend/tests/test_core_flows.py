from datetime import timedelta

from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.core.tenancy import tenant_context
from apps.customers.models import Customer
from apps.licensing.models import License
from apps.organizations.models import Membership
from apps.rbac.roles import Role

PASSWORD = "Str0ng-Pass-123!"


class BaseAPITest(APITestCase):
    def setUp(self):
        cache.clear()  # reset login throttle between tests

    def register(self, org_name, email):
        res = self.client.post(
            "/api/v1/auth/register-organization/",
            {"organization_name": org_name, "full_name": "Owner", "email": email, "password": PASSWORD},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        return res.json()["data"]

    def auth(self, access):
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        return client


class AuthAndEnvelopeTests(BaseAPITest):
    def test_register_login_me(self):
        data = self.register("Acme Travels", "ceo@acme.test")
        self.assertIn("access", data["tokens"])

        login = self.client.post("/api/v1/auth/login/", {"email": "ceo@acme.test", "password": PASSWORD}, format="json")
        self.assertEqual(login.status_code, 200)
        access = login.json()["data"]["tokens"]["access"]

        me = self.auth(access).get("/api/v1/auth/me/").json()["data"]
        self.assertEqual(me["role"], "ceo")
        self.assertEqual(me["organization"]["name"], "Acme Travels")

    def test_bad_login_uses_error_envelope(self):
        self.register("Acme", "a@acme.test")
        res = self.client.post("/api/v1/auth/login/", {"email": "a@acme.test", "password": "wrong"}, format="json")
        self.assertEqual(res.status_code, 401)
        body = res.json()
        self.assertFalse(body["success"])
        self.assertIn("code", body["error"])

    def test_validation_error_shape(self):
        res = self.client.post("/api/v1/auth/register-organization/", {"email": "x"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["error"]["code"], "VALIDATION_ERROR")


class TenantIsolationTests(BaseAPITest):
    def test_org_cannot_see_other_orgs_data(self):
        a = self.auth(self.register("Org A", "a@a.test")["tokens"]["access"])
        b = self.auth(self.register("Org B", "b@b.test")["tokens"]["access"])

        created = a.post("/api/v1/customers/", {"name": "Secret Customer"}, format="json")
        self.assertEqual(created.status_code, 201, created.content)
        cid = created.json()["data"]["id"]

        self.assertEqual(a.get("/api/v1/customers/").json()["data"]["count"], 1)
        self.assertEqual(b.get("/api/v1/customers/").json()["data"]["count"], 0)
        self.assertEqual(b.get(f"/api/v1/customers/{cid}/").status_code, 404)
        self.assertEqual(b.delete(f"/api/v1/customers/{cid}/").status_code, 404)

    def test_cannot_link_lead_to_other_orgs_customer(self):
        a = self.auth(self.register("Org A", "a@a.test")["tokens"]["access"])
        b = self.auth(self.register("Org B", "b@b.test")["tokens"]["access"])
        cid = a.post("/api/v1/customers/", {"name": "A's customer"}, format="json").json()["data"]["id"]
        res = b.post("/api/v1/leads/", {"name": "Lead", "customer": cid}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_manager_fails_closed_without_context(self):
        self.register("Org A", "a@a.test")
        self.assertEqual(Customer.objects.count(), 0)  # no tenant context -> nothing
        self.assertEqual(Customer.all_objects.count(), 0)

    def test_save_without_context_is_refused(self):
        with self.assertRaises(ValueError):
            Customer(name="Orphan").save()


class RBACAndLicenseTests(BaseAPITest):
    def test_accounts_role_cannot_create_leads(self):
        owner = self.register("Org A", "ceo@a.test")
        org_id = owner["organization"]["id"]
        accountant = User.objects.create_user("acc@a.test", PASSWORD)
        Membership.objects.create(user=accountant, organization_id=org_id, role=Role.ACCOUNTS)

        login = self.client.post("/api/v1/auth/login/", {"email": "acc@a.test", "password": PASSWORD}, format="json")
        client = self.auth(login.json()["data"]["tokens"]["access"])
        res = client.post("/api/v1/leads/", {"name": "L"}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(client.get("/api/v1/customers/").status_code, 200)  # accounts may read customers

    def test_expired_license_blocks_access(self):
        data = self.register("Org A", "ceo@a.test")
        License.objects.filter(organization_id=data["organization"]["id"]).update(
            valid_until=timezone.localdate() - timedelta(days=1)
        )
        res = self.auth(data["tokens"]["access"]).get("/api/v1/customers/")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["error"]["code"], "LICENSE_EXPIRED")

    def test_removed_member_loses_access_immediately(self):
        data = self.register("Org A", "ceo@a.test")
        Membership.objects.filter(organization_id=data["organization"]["id"]).update(is_active=False)
        res = self.auth(data["tokens"]["access"]).get("/api/v1/customers/")
        self.assertEqual(res.status_code, 401)


class AuditTests(BaseAPITest):
    def test_create_update_delete_are_audited_and_logs_are_immutable(self):
        data = self.register("Org A", "ceo@a.test")
        org_id = data["organization"]["id"]
        client = self.auth(data["tokens"]["access"])

        cid = client.post("/api/v1/customers/", {"name": "Old"}, format="json").json()["data"]["id"]
        client.patch(f"/api/v1/customers/{cid}/", {"name": "New"}, format="json")
        client.delete(f"/api/v1/customers/{cid}/")

        actions = set(AuditLog.objects.filter(organization_id=org_id).values_list("action", flat=True))
        self.assertTrue({"create", "update", "delete", "org.register"} <= actions)

        with tenant_context(org_id):  # soft-deleted, not physically removed
            self.assertEqual(Customer.objects.count(), 0)
        self.assertEqual(Customer.all_objects.filter(pk=cid).count(), 1)

        log = AuditLog.objects.filter(organization_id=org_id).first()
        with self.assertRaises(PermissionError):
            log.save()
        with self.assertRaises(PermissionError):
            log.delete()
