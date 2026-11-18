"""Guards against a bad merge: every lifecycle endpoint must be routed and listed in Swagger."""

from django.test import SimpleTestCase
from drf_spectacular.generators import SchemaGenerator

EXPECTED = {
    "/api/v1/leads/": {"get", "post"},
    "/api/v1/leads/{id}/interactions/": {"get", "post"},
    "/api/v1/leads/{id}/status-history/": {"get"},
    "/api/v1/leads/{id}/convert/": {"post"},
    "/api/v1/followups/": {"get"},
    "/api/v1/followups/{id}/complete/": {"post"},
    "/api/v1/deals/": {"get", "post"},
    "/api/v1/deals/{id}/": {"get", "patch", "delete"},
    "/api/v1/deals/{id}/confirm/": {"post"},
    "/api/v1/customers/duplicates/": {"get"},
    "/api/v1/deal-payments/": {"get", "post"},
    "/api/v1/deal-payments/{id}/": {"get", "patch"},
    "/api/v1/deal-payments/{id}/submit/": {"post"},
    "/api/v1/deal-payments/{id}/verify/": {"post"},
    "/api/v1/deal-payments/{id}/approve/": {"post"},
    "/api/v1/deal-payments/{id}/reject/": {"post"},
    "/api/v1/deal-payments/{id}/history/": {"get"},
    "/api/v1/deal-payments/invoice-eligible/": {"get"},
}


class RoutesAndSwaggerTests(SimpleTestCase):
    def test_every_endpoint_is_in_the_schema_with_the_right_methods(self):
        paths = SchemaGenerator().get_schema(request=None, public=True)["paths"]
        for path, methods in EXPECTED.items():
            self.assertIn(path, paths, f"{path} is missing from Swagger - check sales/finance urls.py")
            self.assertTrue(methods <= set(paths[path]), f"{path}: expected {methods}, got {set(paths[path])}")

    def test_custom_actions_document_their_own_request_bodies(self):
        paths = SchemaGenerator().get_schema(request=None, public=True)["paths"]
        body = lambda p, m: paths[p][m]["requestBody"]["content"]["application/json"]["schema"]["$ref"]
        self.assertTrue(body("/api/v1/leads/{id}/convert/", "post").endswith("/Convert"))
        self.assertTrue(body("/api/v1/leads/{id}/interactions/", "post").endswith("/InteractionCreate"))
        self.assertTrue(body("/api/v1/followups/{id}/complete/", "post").endswith("/FollowUpComplete"))
        self.assertTrue(body("/api/v1/deal-payments/{id}/reject/", "post").endswith("/Reject"))
