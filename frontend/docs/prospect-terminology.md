# CRM terminology: Prospect

16 November 2026 · `integration/frontend-backend`

## UI vocabulary and compatibility

Use **Prospect / Prospects** for the CRM entity in headings, KPI labels, charts, filters, forms, navigation, accessible labels, permission/help text and empty states. Use sentence case where appropriate: “Live prospects”, “Live open prospects” and “Live won prospects”.

The remaining visible wording was in the CEO CRM summary, department help text and source explanations. Those labels now use Prospect, including loading/empty/error wording, chart accessibility labels and drill-down link text. Existing Sales/Prospect Master, customer views, sidebar, breadcrumbs, filters and forms already used the required vocabulary; they were audited and retained.

Preserved technical names: Django `Lead`, TypeScript `Lead` / `LeadStatus`, `ResourceKind` value `leads`, `data.leads`, `leadStatuses`, `leads:*` permissions, `/api/v1/leads/`, the legacy `/live/sales/leads` frontend route, existing DOM IDs and stored record content. Technical architecture documents may still name the actual model/API. This change does not rename a database table, record, customer/company name or unrelated business term.

CEO totals, formulas, five statuses, seven existing count requests, filters, chart scale, dashboard structure, source separation and permission checks are unchanged. Dark-mode tokens/store, palette, authentication, demo persistence and financial workflows are untouched. No dependencies were added.

## Automated checks

- `npm test`: **251 passed, 0 failed, 0 skipped**; five new terminology tests and an added existing CEO permission-message assertion. All previous workflow/theme tests retained.
- `npm run lint`: PASS (configured Oxlint).
- `.\node_modules\.bin\tsc.cmd -b --pretty false`: PASS.
- `npm run build`: PASS (TypeScript + Vite).

New checks parse frontend static copy with Vite's existing parser, allowing intentional resource/route/DOM identifiers. Rendered CEO loading labels and Sales summaries/filters/breadcrumbs use Prospect. Contract tests preserve count values (70 prospects, 120 customers in fixtures), five status values, seven GET requests and restricted resource behavior. A record named “Lead Logistics” and an update containing “Team Lead Consulting” remain unchanged through the existing adapter; invalid-response copy now says “Invalid prospect.”

These are frontend source, fixture and server-rendered markup checks, not live Django/browser end-to-end execution.

## Manual spot checks

1. With your existing local setup, open `/live/dashboard` as CEO. Confirm the three prospect KPI labels, distribution/accessibility labels, loading/error/empty states and source explanations. Values, positions, filters and drill-down behavior must match the prior dashboard.
2. Open `/live/sales`, `/live/sales/prospects` and the compatibility route `/live/sales/leads`. Expect consistent Prospect Master/Prospect wording, existing status filters and existing CRUD behavior. Customer, Accounts and financial terminology is unchanged.
3. Repeat in Light and Dark mode. Verify labels fit, chart text remains readable, permissions still apply and stored notes/records are intact. Inspect Network if needed: requests still use `/api/v1/leads/`; do not expect a new `/prospects/` endpoint.

## Exact changed files in this pass

Paths are relative to `frontend/`. Earlier uncommitted work is preserved and excluded from this list.

- `src/features/dashboard/live/CeoCrmSummary.tsx`
- `src/features/dashboard/live/CeoPerformance.tsx`
- `src/features/dashboard/live/LiveCeoDashboard.tsx`
- `src/features/dashboard/live/crmMetrics.ts`
- `src/features/records/service.ts`
- `tests/ceo-phase3.test.mjs`
- `tests/prospect-terminology.test.mjs` (new)
- `README.md`
- `docs/integration-phase-1-testing.md`
- `docs/integration-phase-2-accounts-testing.md`
- `docs/integration-phase-3-ceo-testing.md`
- `docs/sprint-2-sales.md`
- `docs/sprint-2-ceo.md`
- `docs/analytics-dependencies.md`
- `docs/backend-api-dependencies.md`
- `docs/prospect-terminology.md` (new)

Final safety checks: all 16 changes attributable to this pass are inside `frontend/`; no baseline frontend files were removed. The 390 tracked/unignored files outside `frontend/`, HEAD, index/staged patch and stash references are unchanged. Theme files, palette and financial-workflow/calculation files match their starting hashes.

The separately monitored, ignored `backend/db.sqlite3` hash **changed during the task**. No Django, SQLite, migration or database-writing command was executed by this pass; only file hashes/metadata were read. The cause is not established. The changed database was left intact, without restoration or other intervention. Do not interpret this report as a claim that the entire database stayed unchanged.

No backend source edits, staging, commits or pushes. Stop after validation.
