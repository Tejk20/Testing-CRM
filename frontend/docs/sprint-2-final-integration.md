# Sprint 2 — final integrated frontend handoff

Branch: `integration/frontend-backend`. Scope: frontend only. An intentional no-commit backend merge remains in progress. This report distinguishes frontend completion from end-to-end production integration. **No new live financial integration is possible from the current merged files.**

## Executive result

Preserved the Phase 1 role/session/navigation/customer/lead work, Phase 2 Accounts/invoice browser workflow and Phase 3 CEO source separation. Rechecked actual merged routes and added cross-feature frontend regressions. The shared demo notice now explicitly distinguishes its single decision from live verification/approval. No production financial adapter, guessed URL/serializer/permission, mock successful server response or automatic demo upload was added.

The merge supplies financial **models and internal services**. It does not expose their functionality through Django REST APIs. Existing live auth/customer/lead adapters already cover the available Sprint 2 HTTP contracts, so no speculative financial integration or rewrite was performed.

## Six Sprint 2 acceptance areas

COMPLETE means complete within the stated frontend/live boundary, not production certification.

| Deliverable | Status | Evidence / remaining boundary |
| --- | --- | --- |
| 1. Role-aware login, dashboards and modular navigation | COMPLETE | `src/features/auth/live/{session.ts,SessionProvider.tsx,navigation.ts,moduleAccess.ts}`, `src/app/router.tsx`; verified `/me/` roles/permissions, access refresh, protected/denied states. Ownership/user provisioning is not supplied by a business role. |
| 2. Sales workspace | PARTIAL | Live customers/details/lead editing and relationship IDs through `src/features/records/`; working browser-demo bookings/receipts/submission under `src/features/sales/`. Deal/payment APIs remain absent. |
| 3. Accounts workspace | PARTIAL | `src/features/finance/` provides demo queues, independent decisions/reasons/audit, invoice preparation/status/preview, issued balances/overdue/customer history. No live financial APIs. |
| 4. CEO dashboard | PARTIAL | `src/features/dashboard/live/` uses live CRM totals/status filters and separately labelled demo financial periods/charts/department workload. Revenue/profit/production financial analytics are unavailable. |
| 5. Real Sales → Accounts → CEO integration / Operations handoff | BLOCKED | Shared browser store synchronizes the demo. New backend services are not REST-accessible; no authoritative financial summary or fulfilment API exists. |
| 6. Integration/testing documentation | COMPLETE | Frontend regression evidence, contract inventory, source classification, backend/analytics dependencies and manual checks below. New backend runtime/browser acceptance is still unverified. |

For the mentor's original six frontend foundations: structure **COMPLETE**; shell/navigation **COMPLETE**; authentication/onboarding **PARTIAL** (live organization/CEO registration and login, missing activation/reset/admin ownership contracts); initial dashboard **PARTIAL** (live CRM plus demo finance); reusable components/layout **COMPLETE**; initial API strategy **COMPLETE** (typed client/adapters, no fabricated financial bindings).

## What changed in the backend versus the earlier audit

All paths in this section are repository-relative and were inspected read-only.

| Capability | Earlier audit | Current merged evidence | API-accessible? |
| --- | --- | --- | --- |
| Deal persistence | Placeholder | `backend/apps/sales/models/deal.py`: tenant Deal with customer/salesperson, title, decimal total_value, deal_date and notes; `sales/migrations/0002_deal.py` | No Deal serializer/viewset/router registration; only Lead is registered |
| DealPayment persistence | Placeholder | `backend/apps/finance/models/payment.py`: linked deal, positive decimal amount, CASH/UPI/ONLINE, reference/date/notes, status and actor/timestamps; finance migrations 0001/0002 | No payment serializer/viewset/route |
| Payment workflow | Missing | `backend/apps/finance/services.py`: transactional create/update/submit/verify/approve/reject with locks, amount/reference/transition checks and audit calls | Internal Python functions only |
| Audit protections | Model protections | `backend/apps/audit/models.py`: model plus QuerySet update/delete guards; `audit/services.py` supports explicit organization/actor and JSON snapshots | No audit-history REST route |
| Invoices/receivables/history | Missing | Invoice model remains a docstring placeholder; no finance serializers/views/routes | No |
| CEO/department/analytics results | Missing APIs | `backend/apps/integrations/analytics/urls.py` is empty; related views/serializers/services are placeholders; Python engine outputs remain separate | No |

Migration files prove schema definitions are present, **not** that the local database has been migrated or that services passed runtime tests. No migration, Django import, manage.py command or database query/write was executed during this implementation.

### Implemented internal rules and API blockers

- Deal and DealPayment inherit `backend/apps/core/models.py:TenantModel`. `objects` is tenant-filtered, excludes soft-deleted rows and returns no rows without tenant context; `all_objects` is deliberately unscoped. Future views must use the tenant-scoped path and bind a validated active membership through TenantJWTAuthentication.
- Sales create/edit/submit is restricted to role Sales and its own deals. Editable receipts are DRAFT or REJECTED. Submitted balance checks count PENDING_ACCOUNTS_VERIFICATION, VERIFIED and APPROVED amounts.
- Accounts alone verifies and approves; CEO/Admin cannot mutate through these internal services even though CEO has a global permission wildcard in the general policy. Approval requires a different actor from verification by default and excludes the original recorder/submitter.
- `verify_payment` and `approve_payment` check recorder/submitter self-review. **`reject_payment` does not currently repeat that actor check.** A user who recorded/submitted as Sales and later becomes Accounts could reach that internal rejection path. Sarvesh must resolve this before exposing it; frontend restrictions cannot secure an API.
- Services rely on the bound tenant context for reads. Future views must ensure request membership matches that context, customer/deal/salesperson relationships belong to the current organization, and current membership/license/permission checks apply to every custom action.
- No custom financial action permission mapping, supported wire response, read selectors/pagination, request idempotency contract or API tests is supplied by the merge. Finance test modules are empty. Source inspection is not runtime validation.

### Backend and demo are deliberately different

| Topic | Internal backend model/service | Preserved browser demo |
| --- | --- | --- |
| Payment stages | DRAFT → PENDING_ACCOUNTS_VERIFICATION → VERIFIED → APPROVED; rejection/resubmission paths | recorded → pending-accounts → verified/rejected; one final review |
| Accounts actors | Accounts-only; separate verifier/approver | Accounts or otherwise permitted independent CEO reviewer; always labelled demo |
| Invoice eligibility | `is_invoice_eligible` is true only for APPROVED payment | One active full-booking invoice; separate draft/preparation/independent issue demo |
| Rejected receipts | Editable/correctable and resubmittable | Final history; distinct replacement receipt |
| Draft balance | Drafts are not committed against deal; submit rechecks capacity | All non-rejected receipts, including unsubmitted, occupy receipt capacity |
| Digital references | Trim/uppercase, max 100; uniqueness excludes rejected entries | Max 120, normalized across all retained receipts; rejected references cannot be reused |
| Money/title limits | Model decimal 14 digits/2 decimals, title 255; serializers still missing | Existing validated demo amount/title limits remain unchanged |

These are not interchangeable DTOs or an approved field mapping. A backend model is not a JSON response contract. Do not convert local verified to server APPROVED, loosen tested demo restrictions, change storage version/data or auto-upload browser records.

## Verified endpoint → frontend mapping

Existing configured origin + `/api/v1/`:

| Method/path | Frontend | Status |
| --- | --- | --- |
| POST `auth/register-organization/` | `/connect/register`, `auth/live/service.ts` | LIVE: real org + CEO/trial registration; not independently verified ownership |
| POST `auth/login/` | `/connect/login` | LIVE: email/password and server-requested organization selection |
| POST `auth/refresh/` | Memory-only session | LIVE: rotating refresh and `/me/` revalidation; no mutation replay |
| GET `auth/me/` | Session, role homes, module/action guards | LIVE: current active tenant membership and server permissions |
| GET/POST `customers/`; GET/PATCH `customers/{id}/` | `/live/crm`, `/live/crm/{id}`, relationship pickers | LIVE: tenant customer records and permitted edits |
| GET/POST `leads/`; PATCH `leads/{id}/` | `/live/sales/leads`, lead relationships/status filter | LIVE: supported fields and customer/self/retained-assignee choices |
| GET customer/lead lists with page_size=1; lead status filter | `/live/dashboard`, `dashboard/live/crmMetrics.ts` | LIVE: count metadata; seven bounded, non-atomic requests |
| No financial routes | `/live/sales`, `/live/finance`, financial CEO panels | DEMO only; no live adapter attached |

Customer/lead ViewSets also support GET lead detail, PUT and soft DELETE, but this frontend does not introduce unrequested deletion/PUT workflows. Their existing create/edit implementation uses POST/PATCH. Swagger/schema URLs are documentation, not evidence of otherwise absent financial APIs.

## LIVE / DEMO / BLOCKED inventory

- **LIVE:** confirmed auth/registration/me/refresh; permission-aware navigation; customer list/retrieve/create/edit; lead list/create/edit, status filters and supported relations; CEO current CRM totals/open/won/status counts.
- **DEMO:** linked/free-text bookings, receipt recording/submission, single-step payment review/reasons/audit; invoice draft/prepare/return/issue/cancel/preview; receivables/overdue/customer financial history; CEO booked/collected activity, periods/charts, issued balances and Sales/Accounts workload. Current source separation and version-3 organization-scoped storage are preserved.
- **INTERNAL, NOT API-ACCESSIBLE:** new Deal/DealPayment persistence and payment verification/approval services. Migration application/runtime correctness was not evaluated.
- **BLOCKED:** real financial workflow/read endpoints, invoice/PDF/delivery/reminder APIs, server financial history and CEO aggregates, recognized revenue/profit, refund/credit/ledger reconciliation, operational handoff, user/ownership/activation management and cross-device financial persistence.
- **ANALYTICS — BLOCKED:** Nihar's Python dataset/comparison outputs have no supported frontend-accessible API. Existing typed analytical adapter stays unbound; no financial total is inferred from live lead estimates or demo receipts.

## Dependencies and next steps

**Sarvesh, required before another financial integration pass:**

1. Publish actual tenant-scoped deal/payment read/write/action APIs with serializers, response/error examples, list filters, pagination and explicit action permission mappings. Confirm the business term booking versus Deal and any Operations handoff relation.
2. Enforce owned-deal access, active membership/license/context, relationship integrity, recorder/submitter restrictions on **every** decision (including rejection), separate verifier/approver policy and CEO/Admin read-only behavior on the server. Add API/security/concurrency/idempotency tests.
3. Confirm reference uniqueness/reuse, editable/rejected/resubmission semantics, strict decimal/date limits and financial audit visibility. Do not treat general role wildcards as service authorization.
4. Supply invoice/receivable/customer-history and authoritative CEO/reporting contracts. Apply/validate migrations through the backend team's own setup process outside this frontend task; current schema readiness is unverified.

**Nihar:** agree recognized revenue/cost/profit, collections at VERIFIED versus APPROVED, invoice allocation/aging/outstanding, refunds/taxes, currency/rounding/time-zone/date bases, comparable-period coverage and source/freshness metadata. Coordinate accessible authorized outputs with Sarvesh.

**Frontend next pass, after those contracts exist:** add explicit replaceable live financial adapters, field/status mapping and Accounts two-stage UI as a separate LIVE flow; retain or explicitly retire demo records by an agreed policy. Extend server-backed CEO widgets only from authoritative outputs. Do not migrate local data or change reviewed financial rules implicitly.

## Beginner Windows CMD startup

These commands use the existing environment/database. **No migrations, package installation, account creation or runtime server calls were run by this implementation.** If the backend warns about unapplied migrations or missing tables, stop and ask Sarvesh; do not resolve the intentional merge or migrate as part of this task.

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

Use the same `http://127.0.0.1:5173` origin/profile for each role. Another origin/device has separate demo storage. If Vite uses a different port, stop the conflicting frontend process and use one consistent origin. Reload requires sign-in again because tokens are memory-only.

Frontend checks (no Django harness):

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
npm test
npm run lint
npm run build
cd ..
git --no-pager status --short
git --no-pager diff --cached --name-status
git --no-pager diff --name-only -- backend
git rev-parse --verify MERGE_HEAD
```

Do not run `npm run test:django`: its existing isolated harness applies migrations. Do not stage/commit/merge/stash/reset/abort or conclude this merge to run tests.

## URLs, users and fictional data

| URL | Role / purpose |
| --- | --- |
| http://127.0.0.1:8000/health/ | Backend health |
| http://127.0.0.1:8000/api/docs/ | Existing generated API documentation; financial endpoints are not registered |
| http://127.0.0.1:5173/connect/login | Existing Django user, no role selector |
| http://127.0.0.1:5173/live/crm | Customer-read; create/update controls require those permissions |
| http://127.0.0.1:5173/live/sales/leads | Lead-read; Sales/CEO and permitted Admin |
| http://127.0.0.1:5173/live/sales | Sales/CEO for demo deal actions; live leads remain reachable |
| http://127.0.0.1:5173/live/finance?view=payments | Accounts/CEO demo payment-read, independent reviewer for decisions |
| http://127.0.0.1:5173/live/finance?view=invoices | Accounts/CEO demo invoice permissions; different creator/preparer for issue |
| http://127.0.0.1:5173/live/finance?view=receivables | Both invoice-read and payment-read |
| http://127.0.0.1:5173/live/dashboard | CEO; CRM and financial permissions checked separately |
| http://127.0.0.1:5173/live/operations | Operations/CEO; fulfilment is blocked |
| http://127.0.0.1:5173/live/settings | Admin/CEO; tenant user management is blocked |
| http://127.0.0.1:5173/dashboard | Separate SunRaj illustrative sample |

Use the existing test organization's Sales, Accounts and CEO users. For invoice issue, use a different Accounts user or the independent CEO **in the demo**. The future internal backend approval flow instead needs two separate Accounts users; CEO is read-only there. Missing test accounts must be supplied by Sarvesh/existing platform administration outside this implementation. Never grant tenant users platform staff/superuser flags to bypass missing APIs.

Use an existing fictional customer or deliberately create a fictional record in an approved test tenant through live CRM. Such manual LIVE saves change Django test records; none were executed by the agent. Missing accounts/data are a setup blocker, not permission to create them through manage.py or run migrations. Never change or clear production organization data.

## Numbered browser test and expected results

1. Sign in separately as CEO, Sales, Accounts, Operations and Admin. **Expected:** established role homes/sidebar permissions remain; no unrestricted role/company selector. Use local sign-out between users.
2. As Sales, open the fictional customer from CRM, edit a note and save; create/edit a fictional lead linked to it and assign to Me. **Expected:** existing customer GET/PATCH and lead POST/PATCH only; unchanged relationship IDs remain intact. Other employees require a directory API.
3. As CEO, Refresh live CRM and select a lead-status link. **Expected:** Django total/status count metadata and the correct filtered lead screen. Failures never fall back to demo totals.
4. As Sales, create two demo bookings A=1,000 and B=500, linked to that customer if permitted. On A record Cash=200, UPI=300, Online=100, using distinct fictional digital references and dates today/earlier. Submit once. **Expected:** local records only, no deal/payment HTTP request, no automatic upload of old data.
5. As independent Accounts, approve Cash=200, reject UPI=300 with `Fictional mismatch`, leave Online=100 pending. **Expected:** empty rejection reason blocked, final decisions cannot repeat, reviewer/time/audit visible. This is the preserved **single-decision demo**, not backend VERIFIED→APPROVED.
6. As Accounts, draft invoice A=1,000, edit dates/notes, prepare it; sign in as another permitted reviewer and issue. Use due yesterday to test overdue, with invoice date on/before due date. **Expected:** one active invoice, maker/preparer cannot issue it, final issued record and history. No legal invoice or server PDF is created.
7. As Sales, inspect A. **Expected:** verified/rejected/pending statuses and reason; active receipts 300, receipt capacity **700**. As Accounts, invoice outstanding is **800** (1,000−200), not 700.
8. As CEO, inspect the separate sources. **Expected for isolated example:** booked 1,500, verified collections 200, issued receivables 800; booking value awaiting verification 1,300 including uninvoiced B. Revenue remains blocked. Live CRM counts are not summed with money. Other saved records affect organization totals.
9. Change period/chart metric. **Expected:** bookings use booking date; collections use verification date. Current receivables, statuses, queues and LIVE counts stay unchanged. Invalid/empty periods show validation/empty states, not fabricated analytics.
10. Reload, sign in to the same organization/origin, and use another same-origin tab for a distinct allowed decision. **Expected:** financial data persists; storage events update the other tab; CRM changes need Refresh live CRM. No auth tokens/passwords in localStorage.
11. Test another tenant and non-CEO roles. **Expected:** tenant A customer/detail IDs unavailable in B, B demo store isolated, non-CEO dashboard route redirects and denied modules expose no records. Missing invoice-read hides CEO invoice totals/links.
12. At 390px width and with keyboard navigation, inspect drawer, tabs, forms, charts and scrollable tables. **Expected:** readable labels/errors, reachable controls and no whole-page horizontal overflow. Mobile/browser validation must be performed manually; unit tests are not layout proof.

## Negative checks / troubleshooting

- Blank names/reasons, malformed email/date, zero/negative/overpayment amounts, duplicate digital references, repeated submission/decision, duplicate active invoice and stale form revisions must fail without saving.
- Sales cannot verify. A recorder/submitter cannot decide its own demo receipt even after role promotion. Issued/cancelled demo invoices remain final. Test role changes only through authorized existing administration; Refresh access must update/hide stale content.
- Offline → Refresh live CRM shows errors, not demo replacements. Offline → Refresh access blocks protected content until retry/sign-in. Reconnect and retry.
- F12 → Network/Console and both terminals: connection refused means check health/origin/port; 401 means session/credentials/membership; 403 means permissions/license; 400 means field/tenant relation validation; 404 means missing/unavailable tenant record. Do not share credentials/tokens.
- Missing Django modules/tables or pending migrations: ask Sarvesh to prepare the backend outside this task. Do not modify setup or conclude the merge. No live finance request should be attempted because none is registered.
- Demo records missing: check organization, origin/profile/device. Do not clear localStorage to fix backend problems. Invalid saved storage is not silently overwritten.
- No new live financial functionality after merging: expected. Python models/services and migration files are not callable REST APIs. The consolidated capability table above is the current integration boundary.

## Files changed by this final pass

- `src/features/sales/workflow/DemoWorkflowNotice.tsx`: clarify simplified demo review versus live verification/approval; no workflow/storage/data changes.
- `tests/sprint2-final-integration.test.mjs`: six cross-feature frontend fixture regressions for confirmed HTTP adapters, demo-only financial actions, source separation, tenant-unavailable details, permission refresh and sign-out persistence.
- `README.md`, `docs/backend-api-dependencies.md`, `docs/sprint-2-final-integration.md`: consolidated findings, current dependencies and manual handoff.

All earlier Phase 1–3 changes remain uncommitted. Existing staged backend changes, merge metadata and stashes must remain intact. Stop after this implementation for manual testing confirmation.

## Actual validation and preservation evidence

| Check | Result |
| --- | --- |
| `npm test -- --test-reporter=spec` | **151 passed, 0 failed, 0 skipped**; six new cross-feature regressions plus all earlier suites |
| `npm run lint` | Passed without warnings |
| `npm run build` | Passed; TypeScript + Vite production build, exit 0 |
| `git diff --check` | Passed |
| Frontend status | 53 changed/untracked frontend files, including the 51 pre-existing Phase 1–3 changes; this final pass touched five frontend files |
| Outside-frontend files | SHA-256 manifest of all 390 tracked/non-ignored outside-frontend files matches the pre-work baseline |
| Staged merge | Same nine backend paths, index entries and binary staged-patch digest as before; zero new staging |
| Merge metadata | HEAD, ORIG_HEAD, MERGE_HEAD, MERGE_MSG and MERGE_MODE unchanged; merge remains in progress |
| Stashes | All four stash refs and stash reflog checksum unchanged |
| Database | Existing `backend/db.sqlite3` checksum unchanged; no Django process, import, migration or database mutation executed |
| Live browser / backend runtime / mobile acceptance | Not run; manual confirmation is required and no production readiness is claimed |

`git --no-pager status --short` was run. Git printed its existing fsmonitor IPC warning; a second read-only status using `git -c core.fsmonitor=false --no-pager status --short` confirmed the expected state. No Git configuration or merge/index content was changed to suppress the warning.

HEAD remains `aa2fd88be66c3a7aa684e1024914ba2f02c57385`; MERGE_HEAD remains `88bec7be7c72c86f1b04365bf1c3fdfd87a60222`. The staged backend patch, organization data and stashes were preserved. Stop here for manual testing confirmation.
