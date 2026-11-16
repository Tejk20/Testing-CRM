# Sprint 2 Phase 4 — CEO workflow visibility

Historical milestone below. The later integration Phase 3 adds live prospect-status counts and browser-demo period charts/current issued receivables: [current CEO guide](integration-phase-3-ceo-testing.md). Storage is now version 3 with Phase 2 invoices. Historical Django/browser validation here was not rerun for the later integration phases; do not run the migration-based harness for this task.

## Scope and access

`/live/dashboard` now shows a CEO Command Centre using the shared Sales → Accounts browser-demo store. It reuses PageFrame, SectionCard, MetricCard, DataTable, HorizontalBarChart, badges, actor/status labels and existing tokens. `/dashboard` remains the original SunRaj illustrative sample; other demo routes, Django auth and real prospect/customer services are preserved.

Only role `ceo` with both deal-read and payment-read access can see financial records or aggregates. The projection also checks the active organization ID. Non-CEO users keep their organization landing page and permitted CRM/Accounts links. Missing permissions, stale other-organization snapshots and storage errors never display fake zero-valued financial totals. The existing Finance/Sales guards and independent-review rules apply after navigation.

## Sources and calculations

The live CRM panel uses the existing Django customer/prospect count services with their own loading/error/retry behavior. The financial section has one explicit browser-demo notice and reads only the existing localStorage workflow. There is no financial HTTP request, ingestion, revenue/profit calculation, payment processing or silent API-to-mock fallback.

The eight KPI cards show booking count/value, submitted receipt count (pending + verified + rejected), pending/verified/rejected counts, verified value and outstanding value. Outstanding means booked minus verified, including pending/unsubmitted/uncovered amounts. Sales remaining balance means booked minus all non-rejected receipts. These definitions are provisional and displayed distinctly. Rejection releases receipt coverage but retains history; replacements do not double-count verified value.

The coverage chart partitions booked value into verified, pending, unsubmitted and no-active-receipt amounts. Follow-up links open pending/rejected Accounts views or Sales. Booking balances show the top eight outstanding amounts; recent activity shows the newest eight saved events with actor, timestamp, amount, current linked receipt status and available decision notes. The view covers all saved local records, with no invented accounting period or growth figures.

Booking links use the existing `/live/sales?booking=<id>` route; submitted-payment links use `/live/finance?payment=<id>&status=<status>`. These are frontend query parameters, not API endpoints. Unsubmitted activity links to its Sales booking. IDs resolve only against the active organization's records; unknown/cross-organization IDs show an unavailable state. Existing filters, close controls and Accounts mutations remain available.

## Persistence and limitations

The existing version-2 envelope and organization-specific localStorage key are unchanged. Overview computation is read-only and follows store updates/storage events. Refresh still clears the in-memory JWT session; after sign-in to the same organization and browser origin, saved demo records reload. There is no company switcher, persisted auth, cross-device financial sync or production audit guarantee. LocalStorage is editable browser state and should contain fictional data only.

## Validation

Run `npm run build`, `npm run lint` and `npm test`. The CEO suite covers role/capability gates, organization mismatches, empty versus unavailable data, partial/rejected/replacement receipts, duplicate actions, refresh persistence, read-only projection, current status/activity order and encoded detail links. Existing workflow/auth/API/dashboard regression suites remain active.

The optional `npm run test:django -- --serve --accounts-qa` harness now provides random disposable Sales, Accounts and CEO users in one in-memory organization, plus a CEO in a separate organization. It runs the existing real Django HTTP contracts before serving browser QA. No backend files or existing databases are edited. Use the printed API origin for a separate Vite process; stopping the harness discards its backend data.

Validated on this branch: production build, clean lint and all 86 frontend tests (nine new CEO tests) passed. The isolated real Django auth/refresh/customer/prospect/tenant-isolation checks passed. Browser QA created a ₹1,200 booking and Cash/UPI/Online partial receipts, submitted three receipts, approved ₹300, rejected ₹400 with a required reason, retained ₹200 pending and ₹100 unsubmitted, then verified Sales and CEO agreed. CEO showed ₹300 verified, ₹900 outstanding and ₹600 without an active receipt. Duplicate submission was disabled and completed decisions offered no repeat action. Booking/payment detail links and normal Finance navigation worked; refresh/re-login restored totals. A second organization's CEO saw only empty records. Mobile checks at 390px found no document/main horizontal overflow; tables scroll within their own region. Existing SunRaj dashboard and Sales/Finance demo routes remained available; browser checks logged no console errors.

## Changed files (relative to frontend/)

- `src/features/dashboard/live/LiveCeoDashboard.tsx` — new overview UI.
- `src/features/dashboard/live/workflowOverview.ts` — typed, guarded, read-only demo projection and detail links.
- `src/features/auth/live/LiveWorkspacePage.tsx` — CEO entry and permitted landing-page links.
- `src/features/sales/workspace/SalesWorkflow.tsx`, `SalesWorkspacePage.tsx` — booking detail links/focus.
- `src/features/finance/AccountsVerificationWorkspace.tsx`, `AccountsQueuePage.tsx` — selected payment/status links/focus.
- `tests/live-ceo-workflow.test.mjs` — new workflow-to-CEO regression coverage.
- `scripts/verify-django.mjs` — optional disposable CEO/second-organization QA fixtures.
- `README.md`, `docs/backend-api-dependencies.md`, `docs/analytics-dependencies.md`, `docs/django-integration.md`, `docs/sprint-2-sales.md`, `docs/sprint-2-ceo.md` — scope and handoff documentation.

## Remaining dependencies

- **Sarvesh:** authoritative aggregates/detail/activity APIs, organization and record authorization, durable booking/payment state, idempotent atomic decisions, audit data, cross-device persistence and correction/reversal contracts. No routes or response envelopes are assumed. See backend-api-dependencies.md.
- **Nihar:** approved KPI/outstanding/revenue definitions, partial/rejected/replacement/refund treatment, currencies, accounting periods, reconciliation/freshness and expected output examples. See analytics-dependencies.md.
- **Atharv:** review CEO hierarchy, read-access policy, balances terminology and workflow navigation.

This is a frontend browser-demo milestone, not a production finance integration.
