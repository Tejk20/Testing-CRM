# Backend API dependencies — Sarvesh

Status: **partially connected**. Local Django code confirms authentication, current identity, customers and leads. See [integration evidence](django-integration.md). The dependencies below remain pending.

## Confirmed and connected

Organization + CEO registration, login/organization selection, rotating JWT refresh, current identity, customer/lead pagination/create/edit and lead status filtering. Success/error envelopes, Bearer transport, membership/RBAC and CRM-license checks come from executable backend code.

## CEO dashboard

Sprint 2 Phase 4 adds a CEO-only overview at `/live/dashboard` from the existing organization-scoped **browser demo store**. It is separate from the live Django customer/lead counts and from `/dashboard`'s static Streamlit sample. The current frontend read gate requires role `ceo`, deal read and payment read access; this is a conservative demo policy, not a new server entitlement.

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
