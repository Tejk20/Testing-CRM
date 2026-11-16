"""Shared helpers for building test data. Add factories here as modules grow."""

from rest_framework.test import APIClient

PASSWORD = "Str0ng-Pass-123!"


def register_org(client: APIClient, org_name="Test Org", email="owner@test.example"):
    """Create an organization + CEO through the real endpoint. Returns the response `data` dict."""
    res = client.post(
        "/api/v1/auth/register-organization/",
        {"organization_name": org_name, "full_name": "Owner", "email": email, "password": PASSWORD},
        format="json",
    )
    assert res.status_code == 201, res.content
    return res.json()["data"]


def authed_client(access_token: str) -> APIClient:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
    return client
