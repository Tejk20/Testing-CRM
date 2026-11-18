# Backend API dependencies — Sarvesh

Status: **partially connected**. Local Django code confirms authentication, current identity, customers and prospects. See [integration evidence](django-integration.md). The dependencies below remain pending.

## Latest staged backend merge — final Sprint 2 boundary

`Deal` and `DealPayment` are now implemented with migration files; `backend/apps/finance/services.py` implements create/update/submit/verify/approve/reject operations. These are internal Python services, not APIs. Sales still registers only LeadViewSet; finance urlpatterns are empty and finance views/serializers are unimplemented. Invoice, receivables, history, CEO aggregate and analytics APIs remain absent. No new HTTP binding can be made from this merge without inventing a contract. Earlier phase notes below describe their original snapshots; the latest evidence and manual guide are in [the consolidated report](sprint-2-final-integration.md).

The service lifecycle has separate VERIFIED and APPROVED stages, Sales-only writes on owned deals, Accounts-only verification/approval and a different-approver requirement. CEO/Admin are read-only internally. This differs from the preserved single-decision browser demo, including reference reuse after rejection, draft balance treatment and invoice eligibility. Do not translate local verified receipts to server APPROVED or upload browser records automatically.

Before publishing APIs, Sarvesh must supply serializers/viewsets/registered routes, custom action-to-permission mapping, active tenant/membership/license validation, stable response/error/pagination formats, deal/customer/salesperson ownership rules, idempotency and atomic read/decision tests. `reject_payment` currently lacks the recorder/submitter self-review check present in verify/approve; close that gap server-side. Its tenant-manager access also depends on correctly bound request context. Frontend code cannot enforce those internal guarantees for future callers.

Nihar must confirm whether collections and invoice receivables depend on VERIFIED or APPROVED, recognition/date/currency/rounding rules, and an accessible tenant-authorized analytical API. No financial KPI or endpoint is inferred from the new model fields. No migrations, Django imports/processes, live authentication or database writes were run during this final integration review.

## Integration Phase 1 boundary

The frontend now retrieves customer details, edits supported prospect/customer relations and offers self/unassignment while preserving existing assignees. An organization-user listing/choice API is still needed for selecting other employees. Django already validates that a selected assignee is an active tenant member; the frontend does not invent a user directory or bypass that check.

Role home routing and `/me/` revalidation are frontend changes only. Organization ownership, tenant user provisioning, role delegation, activation/reset, company switching and persistent-session/server-logout contracts remain backend work. The existing CEO registration and static role policy are unchanged; a business role must not be treated as an ownership assertion. Admin/Operations landing screens show explicit blockers rather than simulated management/fulfilment.

Local demo bookings may store an optional real customer UUID and a name snapshot. This is a browser reference, not a Django foreign key or server booking. Existing saved records normalize a missing ID to null without being overwritten on read. There is no automatic upload of demo bookings/payments. Real financial APIs remain pending. See integration-phase-1-testing.md for LIVE/DEMO/BLOCKED manual tests.

## Confirmed and connected

Organization + CEO registration, login/organization selection, rotating JWT refresh, current identity, customer/prospect pagination/create/edit and prospect status filtering. Success/error envelopes, Bearer transport, membership/RBAC and CRM-license checks come from executable backend code.

## Integration Phase 2 — Accounts

Inspected executable contracts: `backend/config/api_v1.py` includes finance, but `backend/apps/finance/urls.py` has an empty urlpatterns; finance views/serializers and invoice/payment model files contain no implemented APIs. No financial endpoint or response format has been added to the frontend. Default Accounts permissions in `backend/apps/rbac/policy.py` include invoices/payments wildcards and approvals:approve; they describe capabilities, not persistence.

Frontend invoices are distinct from receipts in the existing organization-scoped browser store. Version 3 adds invoices; v1/v2 records normalize in memory without writes and migrate on the next successful action. One active invoice per booking uses its full INR booking value. Draft → prepared → independently issued is a **demo product rule**, not an agreed Django lifecycle. Return/cancel require reasons; issued/cancelled documents are final. Issued invoice outstanding = invoice value − verified linked-booking receipts. Pending/rejected/unsubmitted receipts never reduce invoice outstanding. This is separate from Sales' active-receipt capacity and the existing CEO booking-based demo outstanding.

Sarvesh must confirm actual routes/methods, tenant-scoped customer/booking/invoice/payment relations, response envelopes, pagination/filtering, minor units/decimal encoding and currency, atomic idempotency/concurrency, independent reviewer permissions, audit visibility and retention, legal numbering, invoice line items/taxes/discounts, issue/return/cancel/credit-note rules, refunds/reversals, payment-to-invoice allocation and settlements, due-date/time-zone rules, legal PDF and delivery/reminder contracts. Customer financial history and receivables need authoritative, permission-checked server outputs. Do not upload local demo records automatically.

Nihar must confirm issued-versus-booked receivables, revenue recognition, taxes, verified collection definitions, aging buckets, period boundaries, partial payment/refund treatment, and analytics reconciliation. No profit, recognized revenue, department totals or new CEO metrics are derived in this phase.

Manual setup/testing and LIVE/DEMO/BLOCKED scope: [Phase 2 Accounts guide](integration-phase-2-accounts-testing.md). Local persistence provides neither cross-device durability nor server-grade authorization or an immutable audit trail.

## CEO dashboard

### Integration Phase 3

The CEO now reads customer/prospect pagination counts via `GET /api/v1/customers/` and `/api/v1/leads/`, requesting `page=1&page_size=1`. The existing `status` filter for prospects supplies New/Contacted/Qualified/Won/Lost counts. No unsupported period, aggregate, employee, revenue or analytics query is sent. Open prospects = New + Contacted + Qualified; Won is current status, not a period conversion or revenue figure. Seven bounded requests are independent snapshots; mismatched prospect total/status sums suppress the distribution and derived counts until refresh.

Confirmed routes/serializers/viewsets remain those in `backend/apps/{customers,sales}/`; RBAC and active CRM license are enforced in Django. `backend/apps/finance/urls.py`, `employees/urls.py` and `integrations/analytics/urls.py` still have empty urlpatterns. The `things` router examples in their docstrings are not endpoints. Analytics views/serializers/services contain no frontend-accessible analytical implementation. Existing auth/me/refresh and session guards are reused; no API binding is invented for Nihar's Python functions.

Sarvesh: provide authoritative CEO aggregate/period endpoints for recognized revenue, verified collections, issued receivables/aging, pipeline, department/employee performance and operations, with scope/permissions, dates, currency, missing values, freshness/coverage and consistent snapshot guarantees. Consider replacing seven CRM count calls with a confirmed atomic summary later. Supply both examples and actual routes before binding frontend adapters. No local financial history is uploaded automatically.

See [Phase 3 manual tests and source classification](integration-phase-3-ceo-testing.md). Booked sales and verification-date collections are local demo activity; issued receivables remain the current Phase 2 balance regardless of the selected activity period. They are never summed with live CRM or future analytics outputs.

Sprint 2 Phase 4 adds a CEO-only overview at `/live/dashboard` from the existing organization-scoped **browser demo store**. It is separate from the live Django customer/prospect counts and from `/dashboard`'s static Streamlit sample. The current frontend read gate requires role `ceo`, deal read and payment read access; this is a conservative demo policy, not a new server entitlement.

Sarvesh: confirm the production aggregate/read contract for booking count/value, submitted/pending/verified/rejected receipts, verified amount, outstanding balances and recent workflow activity. Supply examples, actual routes/methods, response envelopes, pagination, money/currency encoding, date/time-zone semantics, freshness/source metadata and errors. No financial API route or wire format is assumed by this implementation.

Enforce organization isolation, CEO/resource permissions, independent verification, allowed transitions, atomic decisions and idempotency on the server. Agree whether users without record access may receive aggregates. Specify booking/payment identifiers and permitted detail links, audit-event ordering/pagination, reviewer metadata visibility, reversals/corrections and replacement-receipt rules. Cross-device persistence and authoritative activity remain unavailable; local demo records must never upload automatically.

Confirm the actual HTTP method/path, workspace and company scoping, vertical-filter parameter names, supported reporting-period filters, and response envelope. No endpoint constants have been added.

The current frontend service accepts workspace/company IDs and an optional vertical ID. Its normalized result contains company identity, role (`ceo`), currency, reporting period, source/validation metadata, filter options, vertical rows, totals, observations and reporting coverage. These names describe the frontend model; the backend can use a different wire format that an adapter explicitly maps.

The response must identify the requested scope and selection. Frontend correlation checks are not tenant authorization. Confirm how authenticated membership scopes data and how requests receive the permitted workspace/company context.

Confirm missing-value serialization, money representation (number, decimal string or minor units), enum values, and provenance fields. The frontend decoder currently expects finite numbers or `null`, percentage-point values and a three-letter currency code after mapping.

## Excel ingestion

The local Python ingestion library provides inspection functions, not HTTP endpoints. Its existing concepts informed `src/features/ingestion/types.ts`: filename, report type, file hash/size, suggested reporting period, sheet dimensions, header suggestions/confidence and warnings. The proposed `WorkbookIngestionService.inspect` operation is a frontend boundary only.

The backend team needs to confirm:

- Upload/inspection method and path; multipart field names for the workbook, scope, report type and reporting period.
- Accepted file formats and size limits. The Python engine currently accepts `.xlsx` with a default 30 MB limit; the Streamlit uploader also offers `.xlsm`. No frontend policy chooses between them yet.
- Synchronous inspection versus asynchronous jobs, including any submission/status lifecycle, error states and cancellation behavior.
- Raw-to-canonical mapping, user confirmation of headers/periods, persistence/import identifiers, duplicate handling and when a dataset becomes available to the dashboard.
- The actual inspection/validation response format and what is omitted from responses. The frontend interface does not require raw workbook bytes or raw sheets to be echoed back.
- Safe retry/idempotency behavior before resubmitting an upload. The HTTP client never retries automatically.

No upload UI, fake upload response, job polling or ingestion HTTP implementation has been added.

## Shared transport

### Authentication and organization onboarding

Login, registration, recovery, organization-draft and demo workspace-selection screens now exist under a separate AuthLayout. Their injectable preview services are local-only. An `authenticated: false` preview receipt is not a proposed session wire format, and a `persisted: false` organization draft is not an organization-creation response.

Separate /connect and /live routes now use the confirmed auth endpoints and protect live views with a verified in-memory session. Recovery/reset-email, invitations/verification, server logout/revocation and an agreed persistent-session strategy remain missing. Local sign-out discards tokens without revoking issued JWTs.

The backend treats Organization as the tenant. Confirm additional-company hierarchy, joining/invitations, settings, organization-list/switching and membership administration. Preview drafts are not persisted; live registration sends only organization_name, full_name, email and password. Currency/time-zone preferences are not supported by registration.

### Transport conventions

Bearer JWTs and the Django error envelope are confirmed. Production origin/CORS settings and duration expectations still need deployment agreement. Local Django settings allow all CORS origins; production defaults list localhost:3000 while Vite uses 5173. Tokens are memory-only; no cross-origin cookies are used.

`VITE_API_BASE_URL` is an HTTP(S) origin only. Any confirmed API/version prefix belongs in the supplied request path. `VITE_API_TIMEOUT_MS` defaults to 15000; request bindings can override this once upload/job timing is agreed. Values are validated only on a real request, so absent configuration does not break the mock dashboard.

The client supports JSON/multipart bodies, cancellation, timeouts and explicit response decoders. Confirmed Django error codes and bounded serializer feedback are decoded; arbitrary response diagnostics stay hidden.

## Remaining modules and password policy

Sprint 2's booking creation, payment recording, Accounts verification and CEO workflow visibility work as a browser-only localStorage demo. Production still needs confirmed booking/customer relationships, currency and monetary representation, payment receipts/references, idempotency, partial-payment rules, submission/verification/rejection states, actor/audit data, server authorization and durable cross-device queue APIs. Current client permissions map Sales demo writes to existing deal permissions; they are not a proposed production payment permission policy. No payment-provider integration exists.

Finance, operations, billing/licensing management, notifications, reports and automation have no registered application routes yet. User/assignment options and organization administration also need APIs.

The isolated HTTP check confirms that common/numeric registration passwords return a 400 VALIDATION_ERROR with non_field_errors in the installed DRF version. The live form displays that feedback. Frontend validation does not duplicate Django's password blacklist.

## Activation handoff

1. Provide the agreed request/response examples and scope behavior.
2. Bind `createApiDashboardService` to `config/api.ts`'s shared client with explicit `buildRequest` and `mapResponse` callbacks.
3. Test successful, empty, forbidden, malformed, cancelled and slow responses against the confirmed contract.
4. Inject the live service and authenticated workspace scope into the existing `DashboardPage`. Coordinate shell workspace identity when live membership is introduced.

Setting an API origin alone does not activate live mode or cause the dashboard to silently fall back to demo figures after an API failure.
