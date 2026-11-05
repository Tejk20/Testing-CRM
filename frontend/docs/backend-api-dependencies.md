# Backend API dependencies — Sarvesh

Status: **pending confirmation**. This document records decisions needed from the backend team, not an existing API specification.

## CEO dashboard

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

Confirm the actual authentication methods/endpoints and session response, verification/invitation flow, password rules, reset-token/email behavior, safe error/field-validation format, session restoration/expiry/logout and credential/CSRF requirements. No accepted credentials, tokens, auth guards or browser session storage have been added.

Confirm organization-versus-company ownership, creation/joining/invitation contracts, initial company preferences, persistence and authoritative workspace membership/role payloads. UI drafts must not grant administrator roles or become company data contexts. The preview catalog currently contains only SunRaj's existing demo, not an authenticated user's organizations.

### Transport conventions

Confirm session/credential transport, CORS requirements, error response formats and status codes, and request-duration expectations. Authentication/refresh behavior is deliberately not implemented. Fetch retains its browser credential default unless an agreed adapter explicitly sets `credentials`.

`VITE_API_BASE_URL` is an HTTP(S) origin only. Any confirmed API/version prefix belongs in the supplied request path. `VITE_API_TIMEOUT_MS` defaults to 15000; request bindings can override this once upload/job timing is agreed. Values are validated only on a real request, so absent configuration does not break the mock dashboard.

The client supports JSON and multipart bodies, cancellation, timeouts, safe error classification and explicit response decoders. It does not assume a backend error envelope or expose arbitrary response bodies to users.

## Activation handoff

1. Provide the agreed request/response examples and scope behavior.
2. Bind `createApiDashboardService` to `config/api.ts`'s shared client with explicit `buildRequest` and `mapResponse` callbacks.
3. Test successful, empty, forbidden, malformed, cancelled and slow responses against the confirmed contract.
4. Inject the live service and authenticated workspace scope into the existing `DashboardPage`. Coordinate shell workspace identity when live membership is introduced.

Setting an API origin alone does not activate live mode or cause the dashboard to silently fall back to demo figures after an API failure.
