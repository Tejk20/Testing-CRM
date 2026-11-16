# Sales workspace implementation and testing

Date: 15 November 2026. Branch: `integration/frontend-backend`.

This pass implements the Sales redesign only. Backend contracts were inspected, not executed. Accounts/CEO screens, their financial calculations and independent-review rules are preserved. No new dependencies or backend endpoints were introduced.

## Delivered behavior and source boundaries

| Feature | Classification | Behavior / limit |
| --- | --- | --- |
| Prospect Master, create, retrieve and edit | LIVE | Reuses Django Lead records, nullable customer/assignee IDs and existing validation. User-facing terminology is Prospect; internal names and URLs remain unchanged. |
| Prospect search and status filter | LIVE records + local search | Search covers the current 20-record page by name/ID/email/phone/source. Status filtering and pagination use the existing server contract. No unsupported search parameter is sent. |
| Prospect profile | LIVE | Name, ID, contacts, source, status, assignee ID, created/updated timestamps. Company, service interest and prospect notes are not current Lead API fields. |
| Calls, follow-ups, responses and notes | DEMO | Repeatable append-only interactions, current responsible user, date/time, contact method, outcome, notes and next follow-up. Newest first; call numbers are derived for display. History is not shared across employees/devices. |
| Sales overview counts | LIVE | Django count metadata for prospects, current `new` status and customers. New-status count is not a date-based acquisition metric. |
| Due/overdue follow-ups | DEMO | Latest local interaction per prospect; scheduled date equals today / precedes today. No prediction, company-wide activity or conversion-rate estimate is invented. |
| Dedicated booking creation and listing | DEMO | Separate full-page creation route, contact/estimate prefill, confirmation, validation, Save/Cancel and return to originating prospect. Existing customer/free-text booking entry remains explicitly available. |
| Customer create/link after confirmation | PARTIAL: LIVE operations + DEMO booking/recovery | Prefills supported contact fields, allows editing, prefers an existing customer and confirms Django's prospect/customer relation before completing the local link. Not atomic conversion. |
| Customer profile and edits | LIVE | Existing customer retrieve/PATCH reused. Default `/live/crm` behavior preserved. |
| Customer relationship/history | LIVE relationships + separate DEMO history | Live-linked prospects; local interaction/link history; demo bookings/payments joined by exact customer ID. Never guess ownership from matching names. |
| Receipts and Submit to Accounts | DEMO | Cash/UPI/Online, digital reference validation, partial receipts, statuses, rejection reasons and audit behavior preserved. New prospect bookings require a live customer ID before payment. |
| Financial/analytics APIs | BLOCKED | Deal/payment Python models and internal services are not registered REST APIs. No live invoices, collections, forecasts or financial history are claimed. |

The platform remains Analytical CRM by Snatcho Labs; existing SunRaj demo routes/assets are untouched. Shared shell, tokens, pointer/focus styles, error boundary, forms, tables, status badges and safe ID generation are reused. New Sales route pages are lazy-loaded with an explicit loading state.

## Confirmed APIs and permissions

Paths below are **existing**, not proposals. Existing authenticated client attaches the JWT/session context; the backend determines the active organization. Frontend does not send an arbitrary organization ID in business-record payloads.

| Existing API | Use in this workflow |
| --- | --- |
| `POST /api/v1/auth/login/`, `POST /api/v1/auth/refresh/`, `GET /api/v1/auth/me/` | Existing authentication/permission refresh, unchanged |
| `GET/POST /api/v1/leads/` | Prospect Master and creation; `page`, `page_size`, optional `status` only |
| `GET/PATCH /api/v1/leads/{id}/` | Prospect details/edits; conversion PATCH sends only `customer` |
| `GET/POST /api/v1/customers/` | Customer selection/catalog and supported customer creation |
| `GET/PATCH /api/v1/customers/{id}/` | Customer verification, profile and edits |

Evidence: `backend/config/api_v1.py`, `backend/apps/accounts/urls.py`, `backend/apps/sales/urls.py`, `backend/apps/sales/views.py`, `backend/apps/sales/serializers.py`, `backend/apps/customers/urls.py` and `backend/apps/customers/serializers.py`. `backend/apps/finance/urls.py` has no registered routes. `backend/apps/core/models.py`, `backend/apps/core/viewsets.py`, `backend/apps/rbac/permissions.py` and `backend/apps/rbac/policy.py` enforce tenant scoping, authentication, licensing and resource actions. These files were read only.

Sales normally has prospect/customer/deal capabilities; Accounts lacks prospect/deal access. Admin ownership/administration never implies financial access. New actions check actual permissions: prospect read/update, customer read/create as appropriate, deal read/create/update as appropriate. Route, UI and demo-store checks are retained; browser storage is not tamper-proof server authorization.

## Routes

All paths below use `http://127.0.0.1:5173` during local testing. Replace `<prospectId>`, `<customerId>` and `<bookingId>` with actual IDs shown by the application.

| Route | Purpose / access |
| --- | --- |
| `/live/sales` | Updated Sales overview, subject to Sales module access |
| `/live/sales/prospects` | Prospect Master; `leads:read` |
| `/live/sales/prospects/<prospectId>` | New prospect details and local interaction history |
| `/live/sales/prospects/<prospectId>/convert?booking=<bookingId>` | New confirmed-booking customer link; prospect read/update, customer read, deal read/update |
| `/live/sales/bookings` | New dedicated booking list/payment workspace; `deals:read` |
| `/live/sales/bookings/new?prospect=<prospectId>` | New full-sized confirmed-prospect booking page; deal read/create plus prospect read |
| `/live/sales/bookings/new` | Booking source selection; existing customer/free-text alternative retained |
| `/live/sales/customers` | Sales customer list, subject to customer-read access |
| `/live/sales/customers/<customerId>` | New Sales profile, live relationships and separate demo transactions |

Preserved compatibility: `/live/sales/leads?status=...`, `/live/sales?booking=...`, `/live/crm`, `/live/finance`, `/live/dashboard`, and the separate public demo routes `/sales`, `/finance`, `/dashboard`. CEO drill-downs using old Sales links still work. Login returns only to recognized, permitted routes. Sales tabs keep navigation inside the existing shell.

## Conversion and persistence safeguards

1. Retrieve the actual live prospect. Require the exact confirmed, organization-local demo booking; never attach a legacy booking by name.
2. Prefer the prospect's existing customer, booking customer or saved creation result. Conflicting identities fail visibly instead of overwriting a relationship.
3. For a new customer, allow edits to supported customer fields. The prospect API supplies only name/email/phone for this prefill. Check a complete bounded customer catalog (up to 1,000 records/50 pages) for matching nonblank email, normalized phone or name. A match requires existing-record selection; an incomplete/changing catalog blocks creation.
4. Persist a creation intent **before** customer POST. Duplicate clicks/coordinators in the tested browser-store scenario cannot repeat POST. Save the returned customer ID for recovery.
5. Re-read the prospect, PATCH only `customer` if needed, then retrieve again to confirm the relationship. Only then link the demo booking and record local completion. Do not automatically change the prospect's backend status to `won` or a nonexistent `converted` status.
6. If POST may have succeeded but its response was lost, automatic creation stays blocked across refresh. Inspect Customers and select the already-created record. If POST succeeded and PATCH failed, resume using its saved customer ID. A definite validation rejection also leaves the conservative intent in place: confirm the outcome before deliberately preparing any replacement through existing customer functionality. Do not clear the journal or retry uncertain POSTs.

This is a recoverable multi-step frontend flow, **not** a cross-device duplicate guarantee or a server transaction. Another user could change a relationship between GET and PATCH. A backend conversion action with idempotency/concurrency control is required to close that race. Existing name-only records are preserved and remain unlinked until an agreed migration workflow exists.

Financial data keeps the existing `analytical-crm:demo-sales:v1:<organizationId>` key/version-3 envelope. Only optional `prospectId`/`confirmedAt` references are added to bookings. Reading older records normalizes missing fields in memory; it does not clear or rewrite storage. IDs, payments, invoice histories, audits and amounts are retained.

Interactions/recovery links use a separate `analytical-crm:demo-prospects:v1:<organizationId>` key with version 1. It stores references, interactions and recovery metadata, **not another live prospect master**. Writes re-read storage and recheck session/organization/permissions. Corruption, quota errors and blocked storage fail without replacing existing data. Web Locks are used where available; the fallback queue is not cross-tab transactional. Browser quota/schema safety bounds still apply to the repeatable interaction list. Same-origin storage events refresh other tabs; other origins/profiles/devices have different demo data.

## Exact changed files

All paths are relative to `frontend/`. No Accounts/CEO implementation, package manifest or lockfile changed.

Modified existing files (13):

- `src/app/router.tsx`
- `src/features/auth/live/navigation.ts`
- `src/features/records/CustomerDetailPage.tsx`
- `src/features/records/RecordsPage.tsx`
- `src/features/sales/workflow/model.ts`
- `src/features/sales/workflow/schema.ts`
- `src/features/sales/workflow/store.ts`
- `src/features/sales/workflow/types.ts`
- `src/features/sales/workspace/BookingForm.tsx`
- `src/features/sales/workspace/LiveSalesRecords.tsx`
- `src/features/sales/workspace/PaymentForm.tsx`
- `src/features/sales/workspace/SalesWorkflow.tsx`
- `src/features/sales/workspace/SalesWorkspacePage.tsx`

Added files (15, including this report):

- `src/features/sales/SalesLayout.tsx`
- `src/features/sales/prospects/ConversionPage.tsx`
- `src/features/sales/prospects/CustomerTransactions.tsx`
- `src/features/sales/prospects/Interactions.tsx`
- `src/features/sales/prospects/JourneyContext.tsx`
- `src/features/sales/prospects/ProspectDetailPage.tsx`
- `src/features/sales/prospects/SalesCustomerPage.tsx`
- `src/features/sales/prospects/context.ts`
- `src/features/sales/prospects/journey.ts`
- `src/features/sales/prospects/selectors.ts`
- `src/features/sales/prospects/services.ts`
- `src/features/sales/prospects/useProspect.ts`
- `src/features/sales/workspace/BookingCreatePage.tsx`
- `tests/sales-prospect-workflow.test.mjs`
- `docs/sales-prospect-workflow.md`

## Automated validation

- `npm test`: **193 passed, 0 failed, 0 skipped**. Includes 28 new Sales regressions plus the prior 165 tests.
- `npm run lint`: configured **Oxlint** passes; ESLint is not configured.
- `.\node_modules\.bin\tsc.cmd -b --pretty false`: passed, exit 0.
- `npm run build`: TypeScript + Vite production build passed, exit 0; no bundle-size warning.
- `git diff --check`: passed. Git status confirms exactly 28 new/modified paths, all inside `frontend/`; no staged changes.
- New tests cover page search, supported retrieve/edit fields, repeated calls and notes, due scheduling, equal-timestamp ordering, duplicate submissions, storage corruption/quota, permissions/tenant boundaries, confirmed booking/payment gates, prefill, duplicate matching, separate conversion coordinators, uncertain POST/PATCH recovery, conflicting customer IDs, legacy relationships, transaction markup, permitted deep links and missing native UUID rendering.
- Existing invoice/Accounts/CEO regressions remain in the full suite. A new combined fixture confirms Cash/UPI/Online → Accounts decision → unchanged CEO totals.
- Tests use synthetic API fixtures and static React rendering. **Live Django/browser end-to-end, keyboard, mobile and LAN acceptance have not been performed.** No Django test harness was run because its setup applies migrations.

Repository preservation was checked against the baseline from before this Sales implementation: the SHA-256 manifest of all 390 tracked/non-ignored outside-frontend files, database checksum, raw Git index, index entries, staged patch, HEAD/ORIG_HEAD and all four stash refs/reflog are unchanged. The starting tree was clean with no active merge; that merge/staging state remains unchanged. HEAD is `c51d55f79db537e5393bedc798ca74f1f749201b`. Read-only Git checks used `--no-optional-locks -c core.fsmonitor=false`. No backend runtime requests, migrations, dependency installs, notification delivery or Git mutations were performed.

## Windows CMD startup and test data

Use the already-prepared backend environment/database. If dependencies, accounts, licensing or migrations are missing, ask Sarvesh to prepare them separately; no setup/database repair is authorized by this frontend pass.

CMD window 1:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\backend
call .venv\Scripts\activate.bat
set DJANGO_SETTINGS_MODULE=config.settings.local
python -B manage.py runserver 127.0.0.1:8000 --noreload
```

CMD window 2:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev -- --host 127.0.0.1 --strictPort
```

Check `http://127.0.0.1:8000/health/` and open `http://127.0.0.1:5173/connect/login`. Use existing **Sales, independent Accounts and CEO users in the same test organization**, plus a user in another test organization. Admin alone does not grant deal capabilities. Ask Sarvesh/existing platform administration for missing memberships; do not enable staff/superuser as a workaround. Optional `/connect/register` creates a real organization/CEO, not Sales/Accounts employees.

Use fictional test records only. Suggested prospect: `Fictional Sales Review`, `sales-review@example.test`, phone `9000000123`, source `Referral`, estimate `1000.00`, status `qualified`, assignment Me. Use a unique fictional name/email if already present. LIVE form saves below deliberately change Django test records; the implementation itself has made no runtime backend requests.

Use one consistent frontend origin/profile for every role. Sign out locally between users. Tokens are memory-only: after refresh, sign in again to reopen the protected URL; local demo history survives.

## Numbered manual verification

1. Sign in as Sales and open `http://127.0.0.1:5173/live/sales`. Expect the existing shell and Overview/Prospect Master/Bookings/Customers tabs. LIVE count cards are separate from DEMO due/overdue cards.
2. Open `/live/sales/prospects`, create the fictional prospect and open its name. Expect POST/retrieve under `/api/v1/leads/`, its stable ID and supported fields. Search its name/email on the loaded page, change status filter, then edit source/assignment. Expect no unsupported fields/search endpoint; customer linkage is managed after confirmed booking.
3. On its detail page choose **Add Call / Follow-up** four times. Use dates today/earlier, distinct responses/notes and next date today/yesterday where valid for the chosen interaction date. Expect four separate entries, derived Call 1–4, newest label and intact earlier notes. Overview due/overdue uses the latest interaction's schedule only.
4. Choose **Create booking**. Expect `/live/sales/bookings/new?prospect=<actual ID>` inside the shell, prefilled contact/valid numeric estimate and editable title/amount/date/notes. Enter `Fictional service`, amount `1000`, date today/earlier. Try saving without confirmation: expect validation and no saved booking. Cancel returns to the prospect. Reopen, confirm and save once.
5. Expect the customer-link route with the saved booking ID. New bookings without a customer cannot record payment. Choose an existing matching customer if offered. For a genuinely new fictional identity choose **Prepare a new customer**, review/edit prefilled fields, check duplicate review, then save once. Expect customer POST only if needed, prospect `customer` PATCH and a confirming GET; no conversion/deal endpoint. Original prospect/status/history remain.
6. Open the linked customer under `/live/sales/customers/<actual ID>`. Expect live profile and linked prospect, separate DEMO notes/link confirmations/booking history. Follow the booking link and confirm its IDs, title and amount. Legacy name-only bookings must not appear as this customer's transactions.
7. In `/live/sales/bookings`, record Cash `200`, UPI `300` with `FICTIONAL-UPI-REVIEW`, and Online `100` with `FICTIONAL-ONLINE-REVIEW`, using distinct references if already saved. Submit to Accounts once. Expect three pending local receipts and **no financial HTTP calls**.
8. Sign out and sign in as independent Accounts; open `http://127.0.0.1:5173/live/finance?view=payments`. Approve Cash, reject UPI with `Fictional reference mismatch`, leave Online pending. Expect mandatory rejection reason, reviewer/time/audit, no repeat final decisions. These are the preserved single-decision demo rules, not the backend's internal verify-then-approve service.
9. Return as Sales to the booking/customer. Expect verified/rejected/pending statuses and reason. For this isolated 1,000 booking: verified `200`; booking value awaiting verification **800**; active receipts `300` (200 verified + 100 pending); remaining receipt capacity **700**. Rejected 300 remains in history but does not consume capacity. Invoice receivables are a separate existing Accounts calculation.
10. Sign in as CEO; open `http://127.0.0.1:5173/live/dashboard`. Expect unchanged separate LIVE CRM and DEMO financial sources. This isolated example adds 1,000 booked and 200 verified; other saved records affect organization totals. No recognized revenue is invented.
11. Refresh, sign in again to the same tenant and reopen the exact prospect/booking/customer URLs. Expect persisted local history and relationships. Check `/live/sales/leads?status=qualified` and `/live/sales?booking=<actual ID>` still work. Existing `/sales` and `/dashboard` samples remain separate.
12. Repeat with an existing customer: create another fictional prospect using that contact, confirm a booking, choose create-new to exercise duplicate detection, then select the existing customer. Expect no duplicate customer POST. Also test `/convert` with a missing/wrong booking: no conversion form or successful mutation.

## Negative tests and troubleshooting

- Blank response/name/title, invalid email/calendar date, future interaction/payment date, missing booking confirmation, negative/zero/excess amount and missing digital reference must show validation. A next follow-up cannot precede its interaction date. Old notes must remain after a rejected save.
- Double-click Save/Submit; reuse a digital reference; attempt a second terminal Accounts decision. Expect no duplicate record/queue/decision. Sales cannot verify. A recorder/submitter cannot review their own receipt even if later assigned a reviewing role.
- As Accounts or a user without required capabilities, open Sales/prospect/booking deep links directly. Expect restricted navigation/content, not financial records. Refresh access after an authorized membership change; stale forms must not save with revoked capabilities.
- In tenant B, try tenant A's prospect/customer IDs and booking URL. Expect live unavailable/forbidden and no A local record. Changing organizations must never copy A's history into B.
- Stop Django or use DevTools offline for a read: expect a visible live error without demo substitution. For conversion failures, reconnect and inspect Customers/prospect first. If customer creation was attempted, resume the existing ID; do not clear storage/repeat POST. Automated tests cover POST response loss/PATCH failure; browser request fault injection is optional in a disposable test tenant.
- At 390px width, test sidebar/tabs, booking fields, interaction history and horizontally scrollable tables. Tab/Shift+Tab/Enter/Space should reach actionable controls and associated errors. This remains manual layout/accessibility acceptance.
- LAN HTTP: use the host PC's reachable address consistently for Vite/API and the existing backend host/CORS policy. A different origin has different local demo storage. Missing `crypto.randomUUID` must use the existing secure `getRandomValues` fallback; if secure randomness is blocked entirely, saving must show a controlled error, not a blank screen or weak ID.
- F12 → Network/Console and both terminals: connection refused → check health/base URL/port; 401 → sign in; 403 → membership/permission/license; 400 → field/tenant relationship validation; 404 → unavailable tenant record. Never share JWTs/passwords. Do not clear localStorage to fix these problems.
- The existing route error boundary offers retry/navigation for unexpected rendering errors without clearing data. After any error during a save, inspect the actual record before retrying; a rendering failure does not imply rollback.

## Remaining contracts and risks

**Sarvesh:** provide tenant-scoped interaction/follow-up APIs, status/conversion history and an employee directory; agree optional prospect company/service-interest fields. Add server search/customer filters and stable pagination for larger catalogs. Supply transactional/idempotent customer conversion with booking/prospect/customer relationships and duplicate/conflict policies. Expose reviewed Deal/payment recording/submission/review APIs and customer financial-history APIs before replacing demo adapters. Preserve distinct internal verification/approval rules; do not map demo statuses blindly. Backend balances, review authorization and audit must remain authoritative.

**Nihar:** confirm definitions/date bases for newly acquired prospects versus `new` status, conversion cohorts, follow-up completion, recognized revenue versus booking value/collections, period coverage, currency and response/activity KPIs. Publish only through an agreed authorized frontend-accessible reporting API. No new analytics or AI service is connected here.

Live contacts/relationships persist in Django; local interactions and transactions do not synchronize across employees/devices, are not a financial ledger, and can be edited by a browser user. Customer matching is deliberately conservative and bounded; names alone may collide. The current partial flow cannot provide cross-device idempotency, atomic rollback or resolve concurrent server edits. Missing backend capabilities remain dependencies, not production-readiness claims.

Stop after this Sales implementation for manual testing confirmation. No stage, commit or push.
