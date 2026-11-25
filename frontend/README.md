# Analytical CRM frontend

The CRM interface uses **Prospect / Prospects**, including CEO metrics and Sales workflows. Django's internal `Lead` model, `leads` resource/permissions, `/api/v1/leads/` API and legacy `/live/sales/leads` compatibility route retain their existing names. User-entered record names and stored data are not renamed.

Web client for **Analytical CRM**, developed by **Snatcho Labs**. The existing **SunRaj Travels demo** and account/onboarding previews are preserved. Separate live routes connect to the locally supplied Django authentication, customer and prospect APIs. Live organization data never uses the SunRaj sample dashboard.

The Streamlit prototype at the repository root is separate and is not used by this app.

Frontend stability: booking/payment/invoice IDs now use a lazy secure UUID helper with a `getRandomValues` fallback for LAN HTTP; missing secure entropy produces a form error. Shared cursor rules and render recovery boundaries preserve the existing workflows/data. [Compatibility audit, validation and localhost/LAN manual checks](docs/frontend-stability-audit.md).

Final Sprint 2 merge review: Django now contains Deal/DealPayment models and internal payment services, but no registered deal/payment APIs or serializers. Existing live auth/CRM and the tested browser-only financial flow are preserved; no new live financial connection is claimed. [Consolidated deliverables, backend findings, validation and Windows manual guide](docs/sprint-2-final-integration.md).

Integration Phase 1 adds permission-based role homes, access revalidation, live customer details and supported prospect relationships, plus optional real-customer references on local demo bookings. [Phase 1 Windows CMD setup and manual tests](docs/integration-phase-1-testing.md).

Integration Phase 2 extends Accounts with separate invoice preparation/review, issued receivables and customer financial history. All financial records remain browser-only; Django finance routes are empty. Existing payment reviews and Sales synchronization are reused. [Phase 2 behavior, startup commands and manual tests](docs/integration-phase-2-accounts-testing.md). This phase stops for manual testing and makes no new CEO integration changes.

Integration Phase 3 extends `/live/dashboard` with live Django prospect-status counts/drill-downs, separate dated browser-demo booking/collection charts, issued receivables using Phase 2 calculations, and source-labelled department workload. Revenue/profit/employee performance and Nihar analytics remain blocked without APIs. [Phase 3 metric definitions, Windows startup and manual tests](docs/integration-phase-3-ceo-testing.md). No demo money becomes an authoritative live or analytical total.

## Stack

- React 19 and TypeScript (strict)
- Vite
- Tailwind CSS 4
- React Router
- Lucide React
- DM Sans, matching the existing prototype

Colour tokens come from the prototype: forest `#19351D`, canvas `#F7F8F4`, line `#E4E9E1`, accent `#F36B21`. Accent is used for marks. Text stays on the forest tones.

## Run locally

For the CRM with Excel email automation on Windows, use the [CRM and n8n launcher guide](../workflows/n8n/README.md).

From `frontend/`:

```bash
npm install
npm run dev
```

The dev server serves http://localhost:5173. Visiting `/` redirects to Dashboard. Use Node 22.22 or newer, as required by the locked React Router dependency.

```bash
npm run lint
npm test
npm run test:dashboard
npm run build
npm run preview
```

Copy `.env.example` to `.env.local` when you need to override the app name or point at an API origin.

## Layout

```
src/
  app/            router
  components/     shared UI and accessible horizontal bar charts
  config/         environment and the route table
  features/       one folder per product module
  hooks/          shared hooks
  layouts/        shell, module links, page frame
  lib/            number/currency formatting and shared API transport
  pages/          routes that are not a product module
  styles/         Tailwind entry and design tokens
```

`src/config/routes.ts` supplies module navigation metadata; `src/app/router.tsx` registers the routes. Existing placeholder pages retain their `PageFrame` and stage notice. The dashboard opts into the full-width frame without that notice.

The desktop sidebar, mobile drawer and topbar are retained. `src/config/workspace.ts` supplies only the SunRaj demo identity. In live routes the topbar uses Django's `auth/me/` identity; navigation stays under `/live/`. Company/role switching, notifications and account administration remain unavailable.

## Connected Django features

Set `VITE_API_BASE_URL` to the Django **origin** (for example `http://127.0.0.1:8000`) and restart Vite. This does not replace demo data or sign anyone in. Start Django separately using the backend README. Production CORS must allow the actual frontend origin; Django's local settings currently allow all origins.

| Route | Connected behavior |
| --- | --- |
| `/connect/login` | Email/password login; organization selection when requested by Django |
| `/connect/register` | Organization + CEO registration; backend creates its trial license |
| `/live/dashboard` | CEO overview; other roles redirect to an allowed role home |
| `/live/crm` | Paginated customer list, create and edit |
| `/live/crm/:customerId` | Django customer retrieve/details and permitted editing; unavailable/forbidden states |
| `/live/sales` | Live CRM counts/links plus organization-scoped local demo bookings, payments and Accounts submission |
| `/live/sales/leads` | Existing paginated prospect list, status filter, create and edit |
| `/live/finance` | Organization-scoped demo payment reviews, invoice queue/preparation/statuses, issued receivables and customer financial history |

Services use the actual `/api/v1/auth/login/`, `register-organization/`, `refresh/`, `me/`, `/api/v1/customers/` and `/api/v1/leads/` routes. Customer/prospect edits use PATCH detail routes. Envelopes, pagination and snake_case fields come from Django's views/serializers. Decimal prospect values remain strings; no currency is inferred.

Access and rotating refresh tokens stay **in memory**, never localStorage/sessionStorage. Identity is established only after `/me/` succeeds. Concurrent expired GET requests share one refresh, re-fetch `/me/`, then retry once. Mutations are never replayed; a 401 requires another sign-in. Access is also rechecked on tab focus/visibility, once per visible minute, manually through Refresh access, and after 403 responses. Protected content is hidden while access is unconfirmed; network failures show retry/sign-out. Changed permissions discard protected forms/data; unchanged permissions retain forms. Local sign-out cancels requests and discards tokens without revoking server JWTs; no logout endpoint exists. Reload requires another sign-in.

Multiple-organization login returns choices without creating a session. Selecting one requires re-entering credentials and another login with `organization_id`. There is no organization-list/switch endpoint. The backend models Organization as the tenant; no company/workspace IDs are invented.

Create/edit controls follow `/me/` permissions. Django remains authoritative for membership, RBAC and CRM licensing. Errors do not fall back to mock records. Prospects can link a tenant-scoped customer, assign to the verified current user, clear assignment, or preserve an existing assignee. Other employee selection needs an organization-user API. Unchanged relationships are omitted from PATCH; explicit clearing sends null. Delete screens and broader server-backed sales workflows remain pending. CEO/Sales/Accounts/Operations/Admin sign in to dashboard/sales/finance/operations/settings respectively when allowed; known permitted deep links are restored after authentication. Admin/Operations workspaces explicitly identify missing backend functions and never infer organization ownership from a business role.

Registration creates real records. If registration succeeds but `/me/` fails, the UI directs the user to sign in rather than register again. If a request is interrupted, check sign-in before retrying registration. Recovery, invitations and additional-company onboarding have no current API.

See [Django integration evidence and verification](docs/django-integration.md).

Sprint 2 Phase 3 scope, persistence, demo permissions and pending booking/payment contracts: [Sales to Accounts workflow](docs/sprint-2-sales.md). Bookings, Cash/UPI/Online receipt recording, Accounts submission and verification operate only on shared localStorage state; they make no Django or payment-provider requests. Accounts decisions and reasons appear in Sales. Authorized reviewers cannot decide receipts they recorded or submitted, and Sales roles cannot verify. Existing Phase 2 records remain readable. Each organization starts empty.

Sprint 2 Phase 4 completes browser-demo CEO visibility at `/live/dashboard`: booking totals, submitted/pending/verified/rejected receipts, verified value, outstanding, coverage, recent activity and permission-checked detail navigation. It requires the CEO role plus booking/payment read permissions and uses the same organization-scoped store without writing new records or seeding data. Real Django prospect/customer counts stay in a distinct panel; financial analytics APIs remain pending. [Phase 4 behavior, validation and files](docs/sprint-2-ceo.md).

## Authentication and organization UI preview

The existing `/` redirect and all business-module routes remain unchanged. A separate `AuthLayout` contains:

| Route | Screen |
| --- | --- |
| `/login` | Login form preview |
| `/register` | Registration form preview |
| `/forgot-password` | Password recovery request preview |
| `/onboarding` | Organization and first-company draft |
| `/workspaces` | SunRaj demo selection and local draft review |

Open `/login` directly or follow links within the preview flow. The layout reuses the application name, PageFrame, Badge, SkipLink, typography and color tokens. Shared form fields provide labels, hints, `aria-invalid`/described errors, password visibility controls and accessible pending/error feedback. A danger color token supports validation without changing the existing palette. Submit controls disable duplicate submission, and invalid forms focus the first invalid field.

`AuthPreviewService` and `OrganizationPreviewService` are injectable, typed **preview operations**, not confirmed authentication API contracts. There are no HTTP endpoints, accepted credentials, account lookups, email sends, identity tokens, authenticated sessions or route guards. Auth receipts explicitly return `authenticated: false`; organization receipts return `persisted: false`. Setting an API origin does not change this behavior.

Use sample details. Passwords are only held in local form state while editing and are cleared after a completed preview; they are not written to storage, URL state or receipts. The demo services do not verify them. Registration's eight-character check is a provisional UI demonstration, not an approved production password policy.

Organization names and initial company preferences become an in-memory draft scoped to AuthLayout. Reloading or leaving the preview flow clears the draft. Drafts have no server IDs, memberships or licenses. Selecting a draft links to its review form; only the existing SunRaj demo can open the existing dashboard. Workspace selection does not imply authentication or access grants.

These preview interfaces remain separate from the live services above. Recovery, invitations, company creation and persistent-session behavior still need backend support. See [backend dependencies](docs/backend-api-dependencies.md).

## CEO dashboard

The dashboard contains sales, profit, transaction and overall-margin KPIs; sales/profit comparisons by business vertical; a sortable performance table; rule-based observations; and reporting-coverage notes. The vertical filter applies to the KPIs, both charts, table and observations. Charts use semantic labels and CSS bars; no chart dependency was added.

The five sample rows reproduce `app.py:548–555`, including Ticketing, Holidays, Visa, Other Income and Service Charge. They are explicitly illustrative and are not verified customer data. Their accounting period is unconfirmed, so the UI says **Sample snapshot** instead of inventing a date or trend.

- Sales: **14,919,685 INR**; profit: **1,435,008.76 INR**; transactions: **854**.
- Overall margin is total profit divided by total sales (approximately **9.6%**), not the average reported margin.
- Demo monetary totals sum paise to preserve the supplied precision. Cards/charts round to whole rupees; the table shows two decimal places.
- Reported vertical margins retain the original source percentages. Missing or incomplete totals display an em dash instead of an assumed zero.
- No staff, service, customer, issue-register, historical or reconciliation results are fabricated. No forecasting or AI capability is claimed.

`components/ui/` provides cards, badges, a sortable table and loading/error/empty states. The existing Tailwind theme and SunRaj logo asset are unchanged.

## API

The CEO dashboard still defaults to mock data and makes no dashboard HTTP requests. A configured API origin does **not** automatically activate live mode; live authentication uses the separate `/connect/` flow. Do not put secrets in any `VITE_` variable.

`src/lib/api/client.ts` is a dependency-free fetch client. `src/config/api.ts` creates the shared client from `VITE_API_BASE_URL` and `VITE_API_TIMEOUT_MS` (default 15000). Construction makes no requests; missing/invalid live configuration is reported only when a real request is attempted. The base URL must be an HTTP(S) origin; confirmed path/version prefixes are supplied by the feature adapter.

Requests explicitly supply a method/path and response decoder. The client supports query values, JSON/FormData bodies, timeout overrides and cancellation. Multipart boundaries are left to the browser. It rejects cross-origin paths and distinguishes HTTP/network/timeout/response errors. An optional error decoder handles Django's confirmed envelope without exposing arbitrary diagnostics. The transport never retries; only the live session wrapper performs the GET refresh behavior described above.

`features/dashboard/types.ts` defines the **provisional frontend contract**:

- `CeoDashboardService.load(query, { signal })` accepts workspace/company identifiers and an optional vertical filter, and supports request cancellation.
- Results include the matching workspace and filter, role (`ceo`), currency, period, source/validation metadata, vertical options, rows, totals, observations and reporting coverage.
- Monetary amounts are major currency units; percentage values use percentage points (`6.9` means `6.9%`); unavailable values are `null`.

`DashboardPage` accepts a service and workspace scope; its defaults use the unchanged `mockDashboardService`. The hook retains loading, cancellation and stale-response protection, and now returns a typed `ServiceError` with safe text, status/category and manual-retry eligibility. Access/configuration failures do not offer a misleading retry; aborted obsolete requests do not replace the current result. Scope/filter checks remain correlation checks, not backend authorization.

`createApiDashboardService` requires a client plus explicit `buildRequest` and `mapResponse` callbacks. There are no default URLs, parameter names or assumed backend envelopes. The mapped response is validated against the existing frontend model before display, including workspace/company/filter correlation. The adapter preserves authoritative totals/observations; it never invokes demo calculations. `model.ts` remains the mock's analytical reference and the UI's sorting helper.

Once contracts are agreed, supply those bindings and inject the resulting service and permitted workspace scope into the existing page. No presentation rewrite or mock replacement is necessary. Provide authenticated workspace context to the shell at the same time as live membership integration.

### Future Excel ingestion

`features/ingestion/types.ts` provides a proposed `WorkbookIngestionService.inspect` interface with file/scope/report input and normalized sheet-inspection metadata informed by the local Python library. This is not an existing HTTP contract. No upload page, backend adapter, fake success state, job lifecycle or field names are supplied. Future adapters can use the shared client's FormData support once the backend transport is confirmed.

Pending decisions are tracked separately:

- [Backend API dependencies — Sarvesh](docs/backend-api-dependencies.md): endpoints, scoping/session transport, ingestion lifecycle and wire formats.
- [Analytics dependencies — Nihar](docs/analytics-dependencies.md): KPI definitions, calculations, precision/coverage and analytical outputs.

## Verification

`npm test` runs all frontend tests using Node's built-in runner and TypeScript support. API tests use injected fetch fixtures and a reserved `.invalid` domain; no actual endpoints or servers are contacted. They cover request configuration, JSON/multipart handling, response validation, cancellation, timeouts, error recovery and analytical-value preservation. Auth/onboarding tests cover input validation, explicitly unauthenticated receipts, cancellation, draft isolation and demo workspace scope. `npm run test:dashboard` remains available for the original dashboard regression suite. Build and lint remain the existing project commands.

## Remaining dependencies and scope

- **Atharv:** review the dashboard hierarchy, shared UI and workspace identity.
- **Sarvesh:** see the separate [backend dependency document](docs/backend-api-dependencies.md).
- **Nihar:** see the separate [analytics dependency document](docs/analytics-dependencies.md).
- **Tejas:** automation/event contracts when those features are scheduled.

Live authentication and customer/prospect list/create/edit, customer details and supported relationships connect to Django. Demo bookings can retain a live customer ID/name snapshot without creating server bookings; legacy free-text records are preserved. Existing authentication/onboarding **UI previews** remain available. Billing, user/permission administration, company switching, operational work and authoritative financial analytics remain pending. Python/Streamlit/backend files are untouched. Backend tenant isolation and permissions remain authoritative.
