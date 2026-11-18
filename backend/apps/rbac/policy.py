"""Role -> permission matrix. Permissions look like "resource:action".
Actions: read, create, update, delete, approve, export, plus the payment workflow
actions submit, verify and reject.  "*" is a wildcard.

This is a STARTING matrix - it gets finalised in deliverable 5 (roles & permissions).
"""

from .roles import Role

ROLE_PERMISSIONS = {
    Role.CEO: {"*:*"},
    Role.ADMIN: {
        "users:*",
        "employees:*",
        "departments:*",
        "settings:*",
        "customers:*",
        "leads:*",
        "audit:read",
        "deals:read",
        "payments:read",
    },
    Role.SALES: {
        "customers:read",
        "customers:create",
        "customers:update",
        "leads:*",
        "deals:*",
        "tasks:*",
        # Payment workflow: Sales records and submits. Never verifies or approves.
        "payments:read",
        "payments:create",
        "payments:update",
        "payments:submit",
    },
    Role.ACCOUNTS: {
        "customers:read",
        "deals:read",
        "invoices:*",
        # Payment workflow: Accounts verifies, approves or rejects. Never records or submits.
        "payments:read",
        "payments:verify",
        "payments:approve",
        "payments:reject",
        "expenses:*",
        "refunds:*",
        "ledgers:read",
        "approvals:approve",
    },
    Role.OPERATIONS: {
        "customers:read",
        "orders:*",
        "bookings:*",
        "vendors:*",
        "tasks:*",
    },
}


def has_permission(role: str, resource: str, action: str) -> bool:
    granted = ROLE_PERMISSIONS.get(Role(role), set())
    return bool(granted & {"*:*", f"{resource}:*", f"*:{action}", f"{resource}:{action}"})


def permissions_for(role: str) -> list[str]:
    return sorted(ROLE_PERMISSIONS.get(Role(role), set()))