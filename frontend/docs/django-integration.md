# Django integration

## Source of truth

Inspected backend/config/{urls.py,api_v1.py,settings/base.py,settings/local.py}; accounts URLs/views/serializers/authentication/tokens; core renderer/exception handler/pagination/viewsets/tenancy; RBAC policy; license permission; customer/lead models/serializers/viewsets; tests/test_core_flows.py. Other module URL files are empty, except integration includes whose own URL modules are empty. Backend docs/API_CONTRACTS.md and INTEGRATION_PLAN.md are planning placeholders.

## Confirmed HTTP contracts

| Method/path | Input | Success data inside {success:true,data:...} |
| --- | --- | --- |
| POST /api/v1/auth/register-organization/ | organization_name, full_name, email, password | organization {id,name}, tokens {access,refresh}; 201 |
| POST /api/v1/auth/login/ | email, password, optional organization_id | requires_org_selection:true + organizations, or false + tokens |
| POST /api/v1/auth/refresh/ | refresh | access and rotated refresh |
| GET /api/v1/auth/me/ | Authorization: Bearer access | user {id,email,full_name}, organization {id,name}, role, permissions |
| GET /api/v1/customers/ | page, page_size | count, next, previous, results |
| GET /api/v1/customers/{id}/ | authenticated tenant context | customer details; wrong/missing tenant record returns unavailable |
| POST /api/v1/customers/ | customer serializer fields | created customer; 201 |
| PATCH /api/v1/customers/{id}/ | changed customer fields | updated customer |
| GET /api/v1/leads/ | page, page_size, optional status | paginated leads |
| POST /api/v1/leads/ | lead serializer fields | created lead; 201 |
| PATCH /api/v1/leads/{id}/ | changed lead fields | updated lead |

Customer: id, name, email, phone, company_name, gst_number, address, notes, created_at, updated_at.

Lead: id, name, email, phone, source, status, estimated_value (decimal string), assigned_to/customer (nullable UUIDs), created_at, updated_at. Status values: new, contacted, qualified, won, lost. The UI supports customer selection through existing list/retrieve APIs and self/unassignment. Existing other assignees are retained; arbitrary employee choices require an organization-user API. Unchanged relations are omitted from PATCH, while explicit clearing sends null. Malformed UUIDs are rejected before requesting a mutation; Django remains authoritative for related-object tenancy.

DRF also provides lead retrieve, PUT and DELETE for these viewsets; these remain unconnected in the UI. Customer retrieve is connected by Phase 1. No dashboard, ingestion, recovery, organization-list or logout routes exist.

Errors: {success:false,error:{code,message,details,request_id}}. Known codes and bounded known serializer-field feedback are displayed; arbitrary diagnostics remain generic.

TenantJWTAuthentication re-checks membership/organization status on every request. Identity/permissions come from /me, not decoded JWT role claims. TenantModelViewSet enforces IsAuthenticated, HasActiveLicense and HasRBACPermission. Tenant filtering uses the JWT organization context rather than browser-submitted organization IDs.

## Demo/live separation

- Existing /dashboard and module routes retain demo/placeholder behavior.
- /login, /register, /forgot-password, /onboarding and /workspaces remain UI previews.
- /connect/login and /connect/register send real requests when submitted.
- /live/* requires a verified in-memory session; navigation stays within that prefix.
- /live/dashboard shows a CEO-only browser-demo workflow overview, separately labelled from live Django lead/customer counts. It never substitutes SunRaj sample figures for the live tenant. Non-CEO roles redirect to a permitted role home; Admin/Operations pages show connected identity and explicit backend dependencies.
- API failures never fall back to mock records. Configuring an origin alone never enables live mode.

Sprint 2 Phase 3 keeps live customer/lead counts and CRUD separate from an organization-scoped localStorage workflow at /live/sales. Demo bookings, Cash/UPI/Online receipts, Accounts submissions and review decisions persist across refresh and re-login. /live/finance offers pending/verified/rejected views for payment readers; decisions also require approval permission and an independent reviewer. Sales roles cannot verify, and neither the recorder nor submitter can decide that receipt. Sales displays decisions/reasons and updated balances. Lead CRUD stays at /live/sales/leads. No booking/payment/review endpoints are called. See sprint-2-sales.md for demo rules, Phase 2 record compatibility and pending backend contracts.

Sprint 2 Phase 4 adds local workflow totals, balances, coverage and recent activity at /live/dashboard for the CEO role with deal/payment read access. Drill-down links open organization-scoped Sales bookings and Accounts submissions using frontend query parameters; existing guards remain authoritative in the UI. CEO figures reload after signing in following a refresh. No server analytics/financial endpoint is called. See sprint-2-ceo.md and the separate Sarvesh/Nihar dependency documents.

## Verification

Run npm run build, npm run lint and npm test.

Optional real HTTP check: npm run test:django. It requires Python with backend requirements, or the isolated packages in ignored frontend/node_modules/.cache/django-contract-env. CRM_PYTHON can select another interpreter. No production npm dependencies were added.

The check imports untouched backend modules, overrides the child process database to SQLite :memory:, applies existing migrations in memory, starts an ephemeral WSGI server and exercises actual frontend adapters. It checks registration/login/me, refresh rotation/old-token rejection, customer/lead list/create/edit, status filtering, tenant isolation and common-password validation errors. The server/database are discarded afterwards; no backend files or existing database are written. --serve keeps this isolated server alive for manual browser checks.

The 11 supplied core Django tests were also run against an in-memory database with bytecode writes disabled. These checks do not certify production deployment, persistent sessions, live analytics or missing APIs.

Browser checks against the isolated backend covered registration, customer creation/editing, lead creation/status filtering, invalid and successful login, reload protection, local sign-out and SunRaj/live separation. The new list screen was checked at mobile and desktop widths. A clean production preview also passed account-page navigation/reload and demo startup without browser console warnings or errors.

## Session boundaries

Tokens stay in memory. Reload requires sign-in. Local sign-out does not revoke issued server JWTs. GET 401 responses may refresh once and must revalidate /me before retrying; mutation requests are never replayed. Failed/uncertain refresh clears the session because rotated refresh tokens cannot safely be retried. Phase 1 also checks access on focus, visibility, each visible minute, manually and after 403. Failed access checks suspend protected views/actions until retry or sign-out. Scope/subject mismatches clear the session, and changed permissions reset protected content. See integration-phase-1-testing.md for the exact manual guide and this phase's frontend-only validation scope; earlier harness results above are historical, not rerun by Phase 1.

Successful registration followed by a failed /me is reported separately so users are not directed to create the organization again. Passwords/tokens never enter storage, URLs, identity snapshots or logs.

See backend-api-dependencies.md for missing contracts and analytics-dependencies.md for Nihar's pending definitions.
