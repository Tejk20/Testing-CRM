# Integration Sprint 2 Phase 3 — CEO dashboard

Branch: `integration/frontend-backend`. Frontend only. Stop after this phase for manual testing confirmation. Earlier Phase 1/2 work and the separate SunRaj `/dashboard` sample are preserved.

## Confirmed integrations and unavailable outputs

- `backend/apps/customers/urls.py`, `views.py`, `serializers.py`: existing customer list/retrieve/CRUD; CEO count uses pagination metadata.
- `backend/apps/sales/urls.py`, `views.py`, `serializers.py`: existing prospect list/CRUD and exact New/Contacted/Qualified/Won/Lost status filter.
- `backend/apps/core/pagination.py`: `page_size` is supported. CEO count calls request one row (`page=1&page_size=1`) and use **count**, never row length or a full-table download.
- Existing Django session client, membership, RBAC and CRM-license checks remain authoritative. No organization IDs, unsupported period parameters or authentication tokens are added to URLs.
- Finance, employee and integration analytics URL patterns are empty. Router examples inside docstrings are not APIs. Analytics views/serializers/services do not implement an accessible contract.
- `engine/dataset.py:dashboard_frames` and `engine/comparison_engine.py:{monthly_series,period_comparison,analytics_readiness}` expose Python outputs to the Streamlit app. They are not HTTP services. The forecasting module contains no callable forecast implementation.
- Nihar analytics is **not connected**. The existing typed `createApiDashboardService` remains available for an explicit future binding, with no invented endpoint, wire format or organization/company mapping.

## Metric classification

| Metric / view | Classification | Calculation / scope |
| --- | --- | --- |
| Customers, prospects | LIVE | Current authenticated tenant pagination count from Django |
| Prospect distribution | LIVE | Five existing status-filter counts; all dates, current statuses |
| Open prospects | LIVE | New + Contacted + Qualified counts |
| Won prospects | LIVE | Current Won status count, not period conversion or revenue |
| Revenue | BLOCKED | No financial API or approved revenue-recognition contract; shown unavailable |
| Profit/margin | BLOCKED | No authoritative costs/profit API; no fabricated figure |
| Period booked sales / booking count | DEMO | Sum/count of saved bookings dated within the selected inclusive range |
| Period verified collections / receipt count | DEMO | Currently verified receipts whose decision date is in range, using device-local date |
| Issued receivables | DEMO | Current Phase 2 issued invoice value minus verified booking-linked receipts; all dates |
| Overdue receivables | DEMO | Positive issued receivables due before today's device-local date |
| Monthly chart | DEMO | Saved booking/verification dates, chronological monthly groups; no interpolated history |
| Sales/Accounts department workload | DEMO | Current booking, payment and invoice statuses; no employee ranking or department revenue |
| Submitted/pending/rejected/verified receipts, coverage | DEMO | Existing all-time workflow formulas, unchanged |
| Booking value awaiting verification | DEMO | All booked value less verified receipts, including uninvoiced bookings |
| Recent activity / booking balances | DEMO | Existing bounded all-time workflow history and top-eight booking table |
| Nihar vertical results, comparisons, reconciliations, forecasts | ANALYTICS — BLOCKED | Python outputs exist in part, but no supported browser API |
| Operations/Administration/employee performance | BLOCKED | No fulfilment, staffing or department reporting API |

No total combines these sources. A valid empty local snapshot has zero demo totals; unavailable API/scope/storage results are not replaced by zeros or SunRaj figures. Financial localStorage can be edited by its browser owner and is not a production ledger or server authorization boundary.

## Filters, refresh and permissions

The activity period supports All saved dates (default), This month to date, Last calendar month, inclusive Last 90 days and validated custom From/To dates. Change the chart between verified collections, booked sales and booking count. The chart shows up to the latest 12 observed months; KPI totals retain the complete selected range. Invalid custom dates show errors. No matching selected activity type shows an empty state.

**CRM counts, issued balances, department workload, coverage, queues and recent activity do not change with activity filters.** Current balances are not historical as-of reporting. Pending/rejected receipts are never verified collections. Collection dates are verification dates, not receipt dates or booking dates. These are explicit demo rules pending Nihar's production definitions.

The live CRM panel sends seven bounded GETs: customer total, prospect total and five prospect-status counts. They are not one atomic snapshot. If the status sum differs from the prospect total, derived open/won metrics and the distribution are suppressed until Refresh live CRM. Failed resources remain independent; an unavailable customer count does not invalidate successful prospect counts. Explicit refresh reloads the counts; it does not generate demo records or start a repeated 403 retry loop.

CEO identity is required for the dashboard. Demo workflow figures also require deal-read and payment-read access; invoice counts/balances/drill-downs additionally require invoice-read. Prospect/customer widgets obey their resource permissions. Other roles retain Phase 1 role destinations. Invoice/payment review guards and independent-review checks are unchanged at drill-down destinations.

## Windows CMD startup

Use the existing local environment/database. Do not install backend packages or run migrations for this phase.

CMD window 1 — Django:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\backend
call .venv\Scripts\activate.bat
set DJANGO_SETTINGS_MODULE=config.settings.local
python -B manage.py runserver 127.0.0.1:8000 --noreload
```

CMD window 2 — React:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev -- --host 127.0.0.1
```

Use `http://127.0.0.1:5173` consistently for every role. Another host, port, browser profile or device has different demo storage. Restart Vite after environment changes. If the existing Django environment lacks modules/tables, ask Sarvesh to repair it; this implementation did not execute or alter backend setup/data.

Frontend validation:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
npm test
npm run lint
npm run build
cd ..
git --no-pager status --short
```

Do not run `npm run test:django` in this phase: its existing isolated harness runs migrations. No live Django/browser/mobile testing was performed during this implementation; the tests use frontend contract fixtures and local workflow state.

## URLs and accounts

| URL | Required identity / purpose |
| --- | --- |
| http://127.0.0.1:8000/health/ | Backend health |
| http://127.0.0.1:8000/admin/ | Existing platform staff/superuser, test-account preparation only |
| http://127.0.0.1:5173/connect/register | Optional real test organization + CEO registration |
| http://127.0.0.1:5173/connect/login | Django sign-in; server-controlled role |
| http://127.0.0.1:5173/live/dashboard | CEO; resource permissions apply separately |
| http://127.0.0.1:5173/live/crm | Customer-read; permitted users can create/edit |
| http://127.0.0.1:5173/live/sales/leads?status=won | Prospect-read; actual supported status filter |
| http://127.0.0.1:5173/live/sales | Sales/CEO deal permissions; demo bookings/payments |
| http://127.0.0.1:5173/live/finance?view=payments | Accounts/CEO payment-read; independent approval permissions for decisions |
| http://127.0.0.1:5173/live/finance?view=invoices | Accounts/CEO invoice permissions; independent reviewer for issue |
| http://127.0.0.1:5173/live/finance?view=receivables | Invoice-read and payment-read |
| http://127.0.0.1:5173/dashboard | Separate illustrative SunRaj sample |

Use the existing fictional test organization, Sales, Accounts and CEO accounts. If absent, an existing platform administrator must create users and active Memberships through `/admin/`. Tenant Admin is not platform staff and does not assert ownership. Without supplied accounts, multi-role tests remain BLOCKED; no fake sign-in or unrestricted role selector exists.

## Fictional KPI example

For an isolated test (or compare deltas from existing organization totals), create one real customer `CEO Phase 3 Test` and three live prospects with New, Qualified and Won statuses. Link the customer to these **demo** bookings:

| Record | Fictional values |
| --- | --- |
| Booking A | INR 1,000; booking date 2026-10-15 |
| Booking B | INR 500; booking date 2026-11-01 |
| A receipts | Cash 200, UPI 300, Online 100; payment date 2026-10-20; unique fictional digital references |
| Accounts decisions | Verify Cash 200 on 2026-11-11; reject UPI 300 with a reason; leave Online 100 pending |
| Invoice A | Full value 1,000; invoice date 2026-11-01, due date 2026-11-05; prepared and independently issued |
| Invoice B | None issued |

Those fixed dates illustrate a test on 11 November 2026. Verification timestamps use the actual device clock; if testing later, select the actual verification month instead of assuming November. Never change the device clock to manufacture history.

Expected all-time demo values: booked sales **1,500**, verified collections **200**, issued receivables **1,000 − 200 = 800**. Overdue is **800** after 5 November. Booking value awaiting verification is **1,500 − 200 = 1,300**, which includes uninvoiced B. Sales remaining receipt capacity for A is **1,000 − (200 verified + 100 pending) = 700**; the rejected 300 releases capacity.

October activity: booked **1,000**, collections **0**. November activity: booked **500**, collections **200** when verification occurs in November. Issued receivables stay **800** in either selection because they are current all-time balances. Revenue remains unavailable. Live CRM counts are independent of every demo amount.

## Numbered browser checks

1. Sign in as CEO and open `/live/dashboard`. **Expected:** organization identity, distinct LIVE and DEMO sections, blocked Revenue and an analytics coverage explanation. No SunRaj figures appear as this tenant's results.
2. Create the fictional customer/prospects through existing live forms; return to CEO and choose Refresh live CRM. **Expected:** real API count increases. F12 Network shows customer/prospect GETs with page_size=1, plus supported status queries; no financial/analytics request. Counts use full pagination totals.
3. Select the Won/New/Qualified pipeline links. **Expected:** `/live/sales/leads?status=...` opens with the correct status selected and sends the supported filter. Edit a prospect status, return and refresh counts to see the change. Existing customer detail/edit and prospect relationships still work.
4. As Sales, create the example bookings/receipts and submit once. As Accounts, verify/reject as above. Prepare invoice A; a different Accounts user/CEO issues it. **Expected:** Phase 2 guards, reasons, reviewer metadata, histories and final statuses remain intact.
5. Return as CEO. **Expected:** the KPI calculations above agree with Sales and Accounts; no invoice B is silently invented, and pending/rejected amounts do not become collections.
6. Change the demo period to custom October, then November. **Expected:** booking and collection activity change using their stated date bases; current receivables/queues/coverage/history and LIVE counts do not. Change the chart metric and inspect chronological month labels.
7. Select an empty period. **Expected:** zero valid demo activity with a meaningful selected-chart empty state; current receivables still show 800. Enter invalid/reversed dates: validation appears rather than fabricated totals.
8. Use booking/payment follow-up links and invoice/receivables department links. **Expected:** existing permitted screens/details open. Accounts decisions update Sales and CEO through the shared store. Operations/Admin links show their existing blocked workspaces without fake department results.
9. Reload CEO, sign in again, and inspect totals. **Expected:** memory-only auth requires sign-in; saved demo financial data persists by organization/origin. Period/chart selections reset to defaults. Live CRM fetches fresh data. Do not expect cross-device demo sync.
10. Use a second same-origin tab to record/decide a distinct permitted receipt; return to CEO. **Expected:** storage events update local financial summaries. CRM changes require Refresh live CRM. Duplicate decisions/submissions remain rejected; viewing CEO never writes financial records.
11. Sign in as Sales/Accounts/Operations/Admin and visit `/live/dashboard`. **Expected:** the existing role home redirects; no CEO financial summary. Use platform administration to change/revoke a test membership, then Refresh access: stale permissions/content must disappear. Restore roles afterward using existing administration.
12. At 390px width, check navigation drawer, KPI wrapping, period/date controls, chart labels, department links and horizontally scrolling booking tables. **Expected:** keyboard-reachable controls and readable status/errors without whole-page horizontal overflow. Manual verification is required; no browser layout claim is based on unit tests.

## Negative tests and troubleshooting

- Organization B must not see A's local balances, live customers/prospects or financial detail IDs. A new organization has genuine zero demo totals, not a sample seed.
- Without invoice-read, a CEO with only deal/payment read can see permitted booking/collection activity but no invoice counts, balances or invoice links. Without required financial read permissions, the workflow section is restricted. Custom permission sets need Sarvesh's supplied accounts/contracts; do not add a frontend role picker.
- Offline → Refresh live CRM must show unavailable metrics, not zeros or demo fallback. Offline → Refresh access must block the protected shell until retry/sign-in. Reconnect and retry.
- A revoked/expired CRM license may return 403. The live error remains visible without repeated automatic requests or demo substitution. Verify role/license with Sarvesh; frontend cannot grant access.
- If statuses change between the seven requests, a mismatched pipeline says it changed while loading. Refresh when editing settles; no false conversion/percentage is derived.
- F12 Network/Console and Django/Vite terminals identify connection/CORS/400/401/403 issues. Check `/health/`, API origin and consistent ports. Restart Vite after environment changes. Never share tokens/passwords.
- Missing data after re-login: confirm same organization, origin and browser profile. Do not clear localStorage to repair an API error. Corrupt/blocked storage must show error/retry, not a zero-valued executive snapshot.
- Revenue/profit/projections/employee performance remain unavailable because their APIs are missing, not because a demo filter failed. Sarvesh supplies authorized APIs; Nihar confirms financial/date/analytical definitions and outputs.

## Phase 3 changed files

- `src/features/dashboard/live/{LiveCeoDashboard.tsx,CeoCrmSummary.tsx,crmMetrics.ts,CeoPerformance.tsx,ceoPerformance.ts}`
- `src/features/records/{RecordsPage.tsx,service.ts}`
- `src/components/charts/HorizontalBarChart.tsx` (optional count captions/chronological ordering; defaults unchanged)
- `tests/ceo-phase3.test.mjs`
- `README.md`; `docs/{backend-api-dependencies.md,analytics-dependencies.md,sprint-2-ceo.md,integration-phase-3-ceo-testing.md}`

The working tree retains earlier uncommitted Phase 1/2 files. No backend/root/engine/ingestion/analytics file, dependency, migration or Git history was changed. No commit, push or merge.

## Verification results

- `npm test -- --test-reporter=spec`: **145 passed, 0 failed, 0 skipped**, including 19 new CEO regressions and every existing Phase 1/2/auth/workflow test.
- `npm run lint`: passed without warnings.
- `npm run build`: passed (TypeScript and Vite production build).
- `git diff --check`: passed. Git noted normal LF/CRLF conversion for the edited chart file; no configuration was changed.
- `git --no-pager status --short`: run; the existing fsmonitor IPC warning appeared. A read-only recheck using `-c core.fsmonitor=false` confirmed **51 changed files, all inside frontend/**. This includes 41 existing Phase 1/2 changes. Phase 3 touched 14 files, four overlapping previous phases.
- No live Django/browser/mobile test was run or claimed. Use the numbered manual checks against the existing setup, then confirm before further development.
