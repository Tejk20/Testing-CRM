# Frontend quality and testing handoff

15 November 2026, `integration/frontend-backend`. This enterprise pass began with the completed, uncommitted 28-path Sales redesign. That work remains present. No backend/analytics/automation/root source or database was changed. No live notification, Django runtime or Python test process was run.

## Audit conclusions and implemented improvements

| Status | Area | Result |
| --- | --- | --- |
| EXISTING preserved | Routing/auth/RBAC | `src/app/router.tsx`, `src/features/auth/live/session.ts`, `SessionProvider.tsx`, `navigation.ts`, `moduleAccess.ts`: role homes, capability checks, tenant session, `/me` refresh, mutation no-replay and explicit denied/loading states. Owner/tenant Admin business policy still needs backend APIs. |
| EXISTING preserved | Sales lifecycle | LIVE Prospect Master/profile/customer CRUD, separate local interactions/bookings/receipts and recoverable customer POST/Lead PATCH composition. Details, full-page booking, link gates and previous notes preserved. Complete walkthrough: [sales-prospect-workflow.md](sales-prospect-workflow.md). |
| EXISTING preserved | Accounts/CEO | Organization-scoped demo reviews/invoices/receivables and independent reviewer checks. LIVE CRM count metadata remains separate from DEMO financial projections; recognized revenue/analytics are BLOCKED. No workspace redesign or financial formula change. |
| EXISTING improvement | Browser locks | `src/lib/browser/data.ts`: locked callbacks now return promises even when validation throws synchronously. This prevents stranded locks in the tested native Node Web Locks implementation and preserves subsequent authorized writes. Fallback queues and denied-lock behavior are retained; this is not cross-device persistence. |
| EXISTING improvement | Relationship stability | `src/features/sales/workflow/store.ts`: relinking an already-linked customer ID is a no-op for the booking snapshot. A later customer-profile rename no longer rewrites its stored booking name. IDs, notes, receipts, audits and balances remain intact. |
| EXISTING improvement | Accessible disabled forms | `src/components/forms/FormField.tsx`: a PasswordField with a disabled input also disables its show/hide button. Existing label/error associations remain. Fieldset disable behavior continues unchanged. |
| EXISTING improvement | Failure handling | `src/features/sales/prospects/services.ts`, `SalesCustomerPage.tsx`: large/changing catalog failures use resource-neutral guidance and are shown explicitly instead of a generic error or misleading empty relationship history. No unsupported backend filter is sent. |
| EXISTING preserved | Shared foundations | Shared fields/notices/tables/status badges, safe UUID fallback, JSON-copy/abort fallbacks, guarded localStorage, source separation and app/route error boundaries are reused. Central pointer/disabled/focus styles already exist in `src/styles/globals.css`. No dependency or theme rewrite. |

**BLOCKED limitations:** no atomic conversion/server idempotency; no interactions, deals, payments, invoices, receivables, reporting or notifications API beyond verified CRM/auth. Frontend cannot repair Python self-rejection authorization or database audit atomicity. Browser queues/localStorage are not a production ledger or reliable multi-device event source. No speculative live adapter was added.

Service boundaries remain explicit: existing `src/lib/api/client.ts` handles transport/timeouts/cancellation; resource services allowlist confirmed fields and decode envelopes. `src/features/sales/prospects/services.ts` orchestrates actual CRM operations only. Demo store commands remain separate. `src/features/dashboard/services/apiDashboardService.ts` requires an explicit backend binding and has no invented default endpoint. Proposed future contracts are documentation, not TypeScript wire types or fake success responses.

## Exact files touched by this enterprise pass

All paths below are relative to `frontend/`. Five implementation files, one test file and six new documents: **12 paths touched**. Three of those implementation files overlap the earlier Sales changes; nine paths are newly changed/untracked relative to the pass entry.

1. `src/lib/browser/data.ts`
2. `src/components/forms/FormField.tsx`
3. `src/features/sales/workflow/store.ts`
4. `src/features/sales/prospects/SalesCustomerPage.tsx`
5. `src/features/sales/prospects/services.ts`
6. `tests/enterprise-quality.test.mjs`
7. `docs/enterprise-architecture-review.md`
8. `docs/backend-development-roadmap.md`
9. `docs/analytics-development-roadmap.md`
10. `docs/automation-development-roadmap.md`
11. `docs/cross-team-integration-plan.md`
12. `docs/frontend-quality-and-testing.md`

The other **25 previously changed Sales paths** are preserved, completing the cumulative **37-path** uncommitted change set:

- `src/app/router.tsx`
- `src/features/auth/live/navigation.ts`
- `src/features/records/CustomerDetailPage.tsx`
- `src/features/records/RecordsPage.tsx`
- `src/features/sales/workflow/model.ts`
- `src/features/sales/workflow/schema.ts`
- `src/features/sales/workflow/types.ts`
- `src/features/sales/workspace/BookingForm.tsx`
- `src/features/sales/workspace/LiveSalesRecords.tsx`
- `src/features/sales/workspace/PaymentForm.tsx`
- `src/features/sales/workspace/SalesWorkflow.tsx`
- `src/features/sales/workspace/SalesWorkspacePage.tsx`
- `src/features/sales/workspace/BookingCreatePage.tsx`
- `src/features/sales/SalesLayout.tsx`
- `src/features/sales/prospects/ConversionPage.tsx`
- `src/features/sales/prospects/CustomerTransactions.tsx`
- `src/features/sales/prospects/Interactions.tsx`
- `src/features/sales/prospects/JourneyContext.tsx`
- `src/features/sales/prospects/ProspectDetailPage.tsx`
- `src/features/sales/prospects/context.ts`
- `src/features/sales/prospects/journey.ts`
- `src/features/sales/prospects/selectors.ts`
- `src/features/sales/prospects/useProspect.ts`
- `tests/sales-prospect-workflow.test.mjs`
- `docs/sales-prospect-workflow.md`

## Executed frontend checks

| Check | Actual result |
| --- | --- |
| `node --test tests/enterprise-quality.test.mjs` | **5 passed**, 0 failed/skipped; includes native Web Locks on installed Node 24.14.1 |
| `npm test` | **198 passed, 0 failed, 0 skipped** (193 preserved + 5 new) |
| `npm run lint` | Configured **Oxlint** passed, exit 0 |
| ESLint | **Not installed/configured**, confirmed by package manifest and missing local executable. Not run or claimed passing; no unsolicited dependency/config migration. |
| `.\node_modules\.bin\tsc.cmd -b --pretty false` | Passed, exit 0 |
| `npm run build` | TypeScript/Vite production build passed, exit 0, no size warning |
| `git diff --check` | Passed; Windows LF/CRLF notices are informational |
| Browser/live/mobile acceptance | Not executed; manual steps below and the Sales guide are pending |
| Backend/analytics/automation tests | Inspected only. No migrations, Python imports/jobs or notification delivery executed; no passing runtime claim |

New regression cases cover synchronous/async lock failure release, a failed then successful financial write using native locks, immutable customer name snapshot with receipt relationships, disabled visibility controls with accessible error markup, and explicit bounded-catalog failure. Existing suites cover token rotation/membership changes, role/tenant restrictions, unknown API responses, storage corruption/quota, UUID/abort/structuredClone fallbacks, invoice rules and Sales → Accounts → CEO source/balance behavior. Unit/static-render tests do not prove DOM focus, computed CSS, server deployment or external delivery.

## Beginner Windows CMD startup

Use the already-prepared environment/database. Missing schema/accounts/dependencies are Sarvesh setup dependencies, not permission for this frontend task to run migrations or change backend configuration. Use fictional records in an approved test tenant.

Window 1:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\backend
call .venv\Scripts\activate.bat
set DJANGO_SETTINGS_MODULE=config.settings.local
python -B manage.py runserver 127.0.0.1:8000 --noreload
```

Window 2:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev -- --host 127.0.0.1 --strictPort
```

Optional frontend-only rechecks:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
npm test
npm run lint
node_modules\.bin\tsc.cmd -b --pretty false
npm run build
```

Do not run `npm run test:django` in this handoff: its isolated setup applies migrations. Keep all real notification/campaign jobs stopped. Do not clear storage, stage files or conclude a merge to test the UI.

## Manual verification and expected outcomes

1. **LIVE identity:** check `http://127.0.0.1:8000/health/`; sign in at `http://127.0.0.1:5173/connect/login` using existing Sales, independent Accounts and CEO accounts in one test organization. Missing accounts must be provided through authorized administration. No unrestricted role selector or extra platform staff grant.
2. **LIVE/DEMO Sales:** open `http://127.0.0.1:5173/live/sales/prospects`, use fictional name/email/phone, record four local follow-ups, confirm a 1,000 demo booking and link/reuse a real test customer. Follow the numbered creation/recovery steps in the Sales guide. LIVE saves affect test Django records; follow-ups/finance remain labelled DEMO.
3. **Snapshot stability:** after linking, edit the customer's live name at `/live/sales/customers/<actual customer ID>`. Reopen the original prospect's customer-link route and confirm the same ID. Expect current LIVE customer name in profile, unchanged booking name snapshot/notes/amount/payment IDs. Conflicting customer IDs remain blocked.
4. **Failure recovery:** in a test tenant, try an invalid amount/reference and then a valid receipt. Also try duplicate/stale submissions from two same-origin tabs. Expect visible errors and ability to continue with a distinct valid action, not a stuck save/blank page. Native synchronous lock-release behavior is directly covered by automated tests; browsers still require acceptance.
5. **DEMO cross-role regression:** record Cash 200, UPI 300 and Online 100 against that 1,000 booking using unique fictional digital references. Submit once. At `http://127.0.0.1:5173/live/finance?view=payments`, independent Accounts approves Cash, rejects UPI with a reason and leaves Online pending. Sales sees 200 verified, 800 booking value awaiting verification and 700 receipt capacity. Existing invoices/issued receivables are separate. At `http://127.0.0.1:5173/live/dashboard`, CEO sees separate LIVE CRM and DEMO financial sources. Other saved data changes organization totals.
6. **Permissions/isolation:** Sales cannot verify; former maker/submitter still cannot decide their own demo receipt after an authorized role change. Accounts cannot open Prospect Master; direct denied routes expose no records. As tenant B, tenant A's live IDs are unavailable and local transactions do not appear. Refresh access must honor backend capability changes.
7. **Refresh/source boundaries:** reload/sign in again with the same origin/profile/tenant. Expect persisted notes/payments without stored credentials. `/sales` and `/dashboard` public samples stay separate. Different origin/device is not synchronized local history.
8. **Errors/compatibility:** stop the backend or use DevTools offline for a read; expect explicit LIVE errors, never fallback demo/zero. Use a disposable profile to test denied storage without clearing existing data. Missing native randomUUID should use secure random bytes; blocked secure randomness should produce a controlled save error. Unsupported schema/corrupt storage must not be silently replaced.
9. **Accessibility/mobile:** at 390px and desktop widths, test drawer, tabs, forms and scrollable tables. Use Tab/Shift+Tab/Enter/Space; check visible focus, field errors, pointer/disabled cues and disabled form buttons while saving. Disabled PasswordField visibility is verified at component level; keyboard/focus/layout acceptance is manual.
10. **BLOCKED integrations:** no deal/payment/report/notification requests should appear in Network. A registered Python model, proposed route or delivery template is not a live connection. No real notification should be sent.

Troubleshoot through F12 Network/Console and both terminals: refused connection → origin/port/health; 401 → sign in; 403 → membership/license/permission; 400 → field/tenant FK validation; 404 → unavailable record in this tenant. Do not share passwords/JWTs. For uncertain customer POST, inspect existing customers and resume the ID, never repeatedly create. For missing tables/migrations, stop and ask Sarvesh. Rendering failure after save does not mean rollback; inspect the record before retrying.

## Safety evidence / handoff boundary

Final checks confirm 12 paths touched by this pass and no removed files. The other 164 pre-existing frontend files match the entry manifest byte-for-byte, including the 25 previously changed Sales files not intentionally touched here. The cumulative uncommitted set is 37 paths, all under `frontend/`.

The SHA-256 manifest of all 390 tracked/non-ignored outside-frontend files matches the baseline from before the Sales work. Raw Git index checksum, index entries, staged patch, HEAD/ORIG_HEAD, stash reflog and all four stash references, and `backend/db.sqlite3` checksum are unchanged. There was no active merge or staged change at entry; that state remains intact. HEAD remains `c51d55f79db537e5393bedc798ca74f1f749201b`. Checks used read-only Git commands with `--no-optional-locks -c core.fsmonitor=false`, without changing configuration.

All implementation/docs remain unstaged and uncommitted. No migrations, backend/database edits, notifications, merges, stashes, resets, branch switches, commits or pushes occurred. No backend security fix, analytics publication or automation delivery is claimed. Stop for manual confirmation.
