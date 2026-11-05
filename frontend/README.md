# Analytical CRM frontend

Web client for **Analytical CRM**, developed by **Snatcho Labs**. The responsive application shell includes a CEO dashboard for the **SunRaj Travels demo workspace**. Separate account/onboarding screens provide a clearly labelled UI preview; they do not authenticate users. Other module pages remain placeholders.

The Streamlit prototype at the repository root is separate and is not used by this app.

## Stack

- React 19 and TypeScript (strict)
- Vite
- Tailwind CSS 4
- React Router
- Lucide React
- DM Sans, matching the existing prototype

Colour tokens come from the prototype: forest `#19351D`, canvas `#F7F8F4`, line `#E4E9E1`, accent `#F36B21`. Accent is used for marks. Text stays on the forest tones.

## Run locally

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

The existing desktop sidebar, mobile drawer and topbar are retained. `src/config/workspace.ts` supplies the read-only SunRaj demo identity and workspace/company identifiers. It is not an authentication or membership system. Notifications and the account menu remain placeholders; real company and role switching are not implemented.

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

Before live authentication is enabled, Sarvesh must confirm sign-in/registration/recovery/session contracts, verification/invitation behavior, password policy, organization/company creation and authoritative workspace memberships. See [backend dependencies](docs/backend-api-dependencies.md). No session persistence or role assignment should be inferred from these preview interfaces.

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

The application still defaults to mock data and makes no dashboard HTTP requests. A configured API origin does **not** automatically activate live mode. No endpoints or session behavior are invented. Do not put secrets in any `VITE_` variable.

`src/lib/api/client.ts` is a dependency-free fetch client. `src/config/api.ts` creates the shared client from `VITE_API_BASE_URL` and `VITE_API_TIMEOUT_MS` (default 15000). Construction makes no requests; missing/invalid live configuration is reported only when a real request is attempted. The base URL must be an HTTP(S) origin; confirmed path/version prefixes are supplied by the feature adapter.

Requests explicitly supply a method/path and a response decoder. The client supports query values, JSON or FormData bodies, timeout overrides and caller cancellation. Multipart boundaries are left to the browser. It rejects cross-origin paths, distinguishes HTTP/network/timeout/response errors and does not retry automatically. No token storage, refresh flow or cross-origin cookie policy is assumed.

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

Authentication/onboarding **UI previews** are implemented. Backend authentication, billing, permissions, real company switching, other role dashboards and unrelated business modules remain unimplemented or unchanged. The Python Streamlit prototype and backend scaffolds are untouched. Frontend scope identifiers and drafts do not implement multi-tenancy or role enforcement.
