import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from tests.factories import authed_client, register_org


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()  # resets login throttling between tests


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def org_owner(api_client):
    """A fresh organization with its CEO logged in: returns (data, authed_client)."""
    data = register_org(api_client)
    return data, authed_client(data["tokens"]["access"])
