"""Per-request tenant (organization) context.

The current organization id lives in a ContextVar. It is set by the
authentication class after the JWT + membership are verified, and cleared by
middleware at the end of every request.
"""

from contextlib import contextmanager
from contextvars import ContextVar

_current_org_id: ContextVar = ContextVar("current_org_id", default=None)


def get_current_org_id():
    return _current_org_id.get()


def set_current_org(org_id):
    return _current_org_id.set(str(org_id) if org_id else None)


def clear_current_org():
    _current_org_id.set(None)


@contextmanager
def tenant_context(org_id):
    """Use in scripts, management commands, workers and tests."""
    token = _current_org_id.set(str(org_id))
    try:
        yield
    finally:
        _current_org_id.reset(token)
