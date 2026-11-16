# End-to-end workflow audit

15 November 2026 · `integration/frontend-backend`

## Evidence and execution boundary

This audit inspected React routes, auth/session, record adapters, Sales journeys, the shared financial demo, Accounts, CEO selectors, Django contracts and tests. It fixed confirmed frontend defects without changing backend files, database, dependencies, palette or CEO dashboard implementation. Earlier uncommitted frontend work is preserved; the file list below covers this audit only.

**No feature is classified LIVE AND VERIFIED in this run.** Existing Django integrations are implemented, contract-inspected and exercised with injected responses, but a running Django/browser session was not tested. No backend requests, migrations or notification jobs were executed. `npm run test:django` was deliberately excluded: `frontend/scripts/verify-django.mjs` calls `migrate`, which this task prohibits.

## Workflow results

| Requirement | Classification | Verified evidence and remaining limit |
| --- | --- | --- |
| Organization registration and login | IMPLEMENTED BUT UNTESTED against running Django | `src/features/auth/live/service.ts`, `session.ts`; `/api/v1/auth/register-organization/`, `login/`, `refresh/`, `me/`. Registration creates an organization and CEO, not arbitrary employee roles. |
| Role homes, sidebar, guarded routes | IMPLEMENTED BUT UNTESTED in browser | `src/features/auth/live/navigation.ts`, `moduleAccess.ts`, `RequireModuleAccess.tsx`, `src/app/router.tsx`. Tests cover role/permission refresh and direct routes. Only CEO has Dashboard; Sales/Accounts do not advertise it. |
| Prospect create/list/retrieve/edit | IMPLEMENTED BUT UNTESTED against running Django | `src/features/records/{RecordsPage.tsx,service.ts,fields.ts}` use existing Lead API; no browser duplicate master. Search is current-page only; status filter/pagination are server-side. |
| Prospect ownership | PARTIALLY IMPLEMENTED | Nullable `assigned_to`, Me/Unassigned/existing assignment. Django scopes records to organization, not exclusively the assigned salesperson. No employee-directory API or own-record-only policy is implemented. |
| Calls, responses, notes and schedules | DEMO ONLY | `src/features/sales/prospects/{journey.ts,Interactions.tsx}` append repeatable entries with actor/date/outcome. Old notes survive. Latest interaction determines due/overdue schedule. There is no independently completable follow-up task/status. |
| Confirmed booking from prospect | DEMO ONLY | `sales/workspace/BookingCreatePage.tsx`, `sales/workspace/BookingForm.tsx`, `sales/workflow/store.ts`: dedicated route, validation, stable IDs, prospect/confirmation references. Not a Django Deal record. |
| Customer prefill/create/link | PARTIALLY IMPLEMENTED | `sales/prospects/services.ts`, `sales/prospects/ConversionPage.tsx`: existing customer POST/GET and Lead customer PATCH/GET plus local recovery journal. Confirmed matching booking required. Not atomic conversion; no automatic `won`/invented `converted` status. |
| Customer profile and history | PARTIALLY IMPLEMENTED | `records/CustomerDetailPage.tsx`, `sales/prospects/{SalesCustomerPage.tsx,CustomerTransactions.tsx,selectors.ts}`: API-backed profile/lead links; separate demo interaction/booking/payment history joined by exact ID. |
| Cash/UPI/Online payments and submission | DEMO ONLY | `sales/workflow/{model.ts,store.ts}`, `sales/workspace/{PaymentForm.tsx,SalesWorkflow.tsx}`: integer amounts, digital references, booking association, partial payments and duplicate-action checks. Prospect booking needs a customer link before payment. |
| Accounts queue, decisions and Sales update | DEMO ONLY | `finance/AccountsVerificationWorkspace.tsx`, shared store. Independent approval/rejection, mandatory rejection reason, actor/time/history; terminal decisions cannot repeat. Same browser origin/profile/organization only. |
| Invoices and receivables | DEMO ONLY | `finance/invoices/{model.ts,InvoicesWorkspace.tsx}`, `ReceivablesWorkspace.tsx`: distinct documents, draft/prepared/issued/cancelled, independent issue, verified-receipt deductions. No legal tax invoice, PDF API, ledger or real reminder. |
| CEO CRM metrics | IMPLEMENTED BUT UNTESTED against running Django | `dashboard/live/crmMetrics.ts`: count metadata from customer/lead list/status endpoints. Separate requests are not a single database snapshot; the existing consistency check flags mismatched pipeline totals. No financial API is guessed. Existing UI/calculations unchanged. |
| CEO financial visibility | DEMO ONLY | `dashboard/live/workflowOverview.ts` consumes the same local store, separately labelled from CRM counts. Booking value, verified receipts and invoice receivables are different measures; none proves recognized revenue/profit. |
| Authoritative financial/analytics reporting | BLOCKED BY BACKEND | No registered Deal/payment/invoice/receivables/reporting REST routes. Python analytics outputs are not a frontend-accessible reporting contract. |
| Operations/Admin business workflows | PARTIALLY IMPLEMENTED | `auth/live/LiveRoleWorkspacePage.tsx` is an access-aware landing page. No verified fulfillment handoff or tenant user-management API/UI is established. |

Paths in this table are relative to `frontend/src/features/` where not explicitly prefixed with `src/`.

## Confirmed defects and fixes

1. **Wrong record identity could be accepted.** Retrieve/PATCH now reject responses whose ID differs from the requested record. UUID casing is normalized for comparison. Invalid results cannot complete a customer-link flow. This does not independently validate tenant identity because the response has no organization field; Django must enforce tenancy.
2. **Unchanged form fields could overwrite newer server notes/contact details.** Editors now PATCH only explicit changes relative to the opened record. Explicit clearing still works. Concurrent changes to the same field still need backend version/conflict handling.
3. **An uncertain creation result could encourage duplicate POSTs.** A per-editor controller blocks parallel saves and further creation after network/timeout/invalid-response/server-failure/dispatched-abort outcomes. The UI explains that creation may have succeeded. Definitive validation errors remain retryable; pre-dispatch cancellation sends nothing. No successful result is fabricated.
4. **Cancel could return to stale record data after a failed save.** Cancel now reloads the relevant list/customer/prospect view. A reload is a recovery check, not proof that an in-flight server operation cannot complete later.
5. **Follow-up totals repeatedly scanned the entire history.** A single-pass latest-interaction map preserves chronological/tie behavior and reduces O(N × distinct prospects) work to O(N). A 1,000-prospect access-count regression verifies this bound; no device/FPS benchmark is claimed.

The general creation guard is not durable across reopening a form, reloads, tabs or devices. Check the organization records and confirm an uncertain outcome before deliberately creating again. The existing conversion journal provides stronger same-browser recovery; it still cannot replace server idempotency.

## Authentication and navigation findings

| Role | Preferred route | Important boundary |
| --- | --- | --- |
| CEO | `/live/dashboard` | CEO dashboard preserved; drill-down still needs resource capabilities. |
| Sales | `/live/sales` | Prospects/customers/bookings; no Dashboard sidebar link or Accounts verification. |
| Accounts | `/live/finance` | Reviews/invoices/receivables; no Dashboard sidebar link or prospect/deal access. |
| Operations | `/live/operations` | Permission-aware landing; execution workflows incomplete. |
| Admin | `/live/settings` | Administration differs from CEO ownership and financial authority. |

Unavailable preferred modules fall back to a permitted module, then `/live/access`. Unknown URLs show the existing not-found state. A non-CEO `/live/dashboard` visit returns to its permitted home. A guarded forbidden module shows an access state rather than restricted records.

Tokens remain in memory, not localStorage. Browser refresh requires login again; restoring persistent authentication is not implemented. GET-only refresh/retry avoids automatic mutation replay. Focus/visibility/periodic/manual identity checks re-read backend permissions, suspend application access on failure and reject stale/expired sessions. Local logout drops identity/tokens but does not revoke tokens server-side or erase demo transactions. Full expiry, network and role-switch behavior was tested with injected auth responses, not real JWT expiration in a browser.

## Confirmed APIs and backend blockers

Existing routes: auth registration/login/refresh/me; customer and lead list/create/retrieve/update/delete under `/api/v1/customers/` and `/api/v1/leads/`. Frontend uses GET/POST/PATCH. Evidence: `backend/config/api_v1.py`, `backend/apps/{accounts,customers,sales}/urls.py`, serializers/views; `backend/apps/core/{models.py,viewsets.py}`, `backend/apps/rbac/{policy.py,permissions.py}` and `backend/apps/accounts/authentication.py`.

**Sarvesh — priority order:**

1. Close the internal finance self-rejection gap before exposing it: `backend/apps/finance/services.py::reject_payment` lacks the recorder/submitter check present in `verify_payment` and `approve_payment`. Review atomic CRM save+audit behavior in `backend/apps/core/viewsets.py`: a save can precede audit failure. Frontend uncertainty handling reduces retries; it cannot roll back the database.
2. Publish tenant-scoped Deal/payment serializers, permissions and APIs around existing models/services. `backend/apps/finance/urls.py` is empty and Sales router exposes only leads. Preserve backend verification then separate approval; the demo's single approval → `verified` decision is not an interchangeable contract. Validate migration dependencies independently before deployment; no migration was run here.
3. Add transaction-safe/idempotent conversion and create operations, database duplicate policies, conditional updates/versioning, stable search/pagination and employee directory. Add interaction/follow-up APIs with completion/history and explicit assignment policy.
4. Provide authoritative invoices, receivables, customer financial history and CEO reporting. Agree approval/recognition/currency/timezone rules. Backend `DealPayment.is_invoice_eligible` requires APPROVED; local demo invoice eligibility differs and must not be mapped blindly.

**Nihar:** agree KPI definitions, date bases, coverage and permissions; distinguish `new` status from new-in-period prospects and booking value from recognized revenue/collections. Publish validated results through an authorized reporting API. No analytics/forecast/AI integration is claimed.

Backend tests were inspected, not executed. Several per-app test files are scaffolds; finance needs maker/checker, cross-tenant, concurrency, duplicate reference, partial-payment and audit rollback tests. `backend/tests/test_core_flows.py` needs its immutable-audit exception expectation reconciled with the actual exception type before relying on it as evidence.

## Automated evidence and acceptance

- `npm test`: **231 passed, 0 failed, 0 skipped**; 15 new integrity regressions. Existing 216 tests retained.
- `npm run lint`: PASS using configured **Oxlint**. ESLint is not installed/configured; no ESLint pass is claimed.
- `.\node_modules\.bin\tsc.cmd -b --pretty false`: PASS.
- `npm run build`: PASS, including TypeScript and Vite production bundles.
- Tests use injected fetch responses, memory storage, selectors and server-rendered markup. They cover the combined prospect → conversion → three payment modes → Accounts → Sales/CEO/receivables path, failure recovery, roles, storage and compatibility. They do not execute a browser or real Django.
- Final read-only Git/status and hash checks: all changed paths are inside `frontend/`; 390 tracked/unignored files outside it are unchanged. Database hash, HEAD, raw index/staged patch and stash references are unchanged. No active merge was present at inspection or completion. No staging or other Git mutation was performed. `git diff --check` passed (existing LF/CRLF conversion notices only). Baseline file hashes also confirm the CEO feature, auth implementation, shared financial store/calculations, palette and chart components are unchanged in this audit.

Overall **BLOCKED for production financial workflows**; frontend **PARTIALLY READY for manual acceptance**. Follow [manual-regression-testing.md](manual-regression-testing.md), [data-integrity-review.md](data-integrity-review.md) and [production-readiness-checklist.md](production-readiness-checklist.md). Stop for manual confirmation; do not stage, commit or push.

## Exact files changed in this audit

Relative to `frontend/` (earlier uncommitted work is not attributed to this pass):

- `src/features/records/service.ts`
- `src/features/records/fields.ts`
- `src/features/records/mutation.ts` (new)
- `src/features/records/RecordsPage.tsx`
- `src/features/records/CustomerDetailPage.tsx`
- `src/features/sales/prospects/ProspectDetailPage.tsx`
- `src/features/sales/prospects/journey.ts`
- `tests/workflow-integrity.test.mjs` (new)
- `docs/end-to-end-workflow-audit.md` (new)
- `docs/data-integrity-review.md` (new)
- `docs/production-readiness-checklist.md` (new)
- `docs/manual-regression-testing.md` (new)
