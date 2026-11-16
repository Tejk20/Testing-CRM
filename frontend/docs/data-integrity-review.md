# Data integrity review

15 November 2026. Code inspection plus frontend fixture tests; no running Django or browser database was exercised.

## Authoritative records and relationships

| Entity | Authority / relationship | Integrity limit |
| --- | --- | --- |
| Prospect | Django Lead UUID; nullable `customer` / `assigned_to` | Existing `/api/v1/leads/`; organization-wide permissions, not assigned-user-only access. |
| Customer | Django Customer UUID | API supports profile/notes, not a transaction ledger; no guaranteed cross-device customer uniqueness contract. |
| Calls/follow-ups | Organization-local journey entries referencing prospect UUID and actor snapshot | Append-only local history, not another prospect master; unavailable to another browser/device. No independent follow-up completion entity. |
| Booking | Organization-local ID, optional exact prospect/customer UUID and confirmation timestamp | Legacy free-text bookings survive. No inference from equal customer names. Real Django Deal is not exposed through REST. |
| Payment | Local ID, required booking ID, integer paise, method/reference, immutable decision/audit | Must belong to the local organization and valid booking. A prospect booking must be linked before receiving payments. Not bank evidence or a backend ledger. |
| Invoice | Separate local document ID and booking reference | Issued receivables deduct verified receipts only. Demo document is not a legal invoice; backend eligibility is different. |
| CEO summary | Projection of local finance, separately from API-backed CRM counts | Never combine demo collections with live customer/lead counts into an authoritative financial result. |

Evidence: `src/features/records/service.ts`; `src/features/sales/prospects/{journey.ts,services.ts,selectors.ts}`; `src/features/sales/workflow/{types.ts,schema.ts,model.ts,store.ts}`; `src/features/finance/invoices/model.ts`; `src/features/dashboard/live/workflowOverview.ts`.

## Duplicate prevention and recovery

- General record creation now blocks a concurrent request and repeated submission after an uncertain response **within the same open editor**. If Django committed but its response failed, the frontend does not claim rollback or retry automatically. Cancel reloads authoritative records. Reopening/reloading can create again: confirm the outcome with the backend owner when unclear. A temporarily empty list cannot prove an in-flight request failed.
- Record GET/PATCH results must match the requested ID. Explicit-edit PATCH preserves unrelated fields, including newer server notes. This does not solve two employees editing the same field; use server version/conditional-write contracts.
- Conversion requires the exact confirmed booking/prospect, prefers existing customer IDs and scans a bounded customer catalog for nonblank email/phone/name matches. Incomplete/changing catalogs block creation. A durable local creation intent precedes POST, and the returned customer ID supports resumption. The Lead relation is retrieved again before local completion. No invented conversion endpoint/status or atomicity is claimed.
- Booking/payment IDs and repeated request checks protect the local tested workflow. Digital-reference normalization, duplicate references, amount bounds and transition validation are implemented in the store. Server constraints/idempotency remain essential for live payments. General customer creation cannot guarantee uniqueness, especially across employees/devices.
- Local Accounts review requires a different recorder/submitter and current reviewing permission, even after a maker's role changes. Terminal review cannot repeat. Invoice maker/preparer cannot issue their own document. These checks are enforced in store actions as well as UI, but browser storage can be manipulated by its user.

## Persistence and isolation

Existing keys are preserved:

- Financial workflow: `analytical-crm:demo-sales:v1:<organizationId>`; current envelope version 3, with nondestructive legacy v1/v2 normalization on read.
- Interactions/conversion recovery: `analytical-crm:demo-prospects:v1:<organizationId>`; version 1.

Reads reject invalid organization/version/relationships/history. Storage corruption, blocked access and quota errors show failures rather than replacing the saved value or reporting successful writes. Existing schema safety limits still apply; repeatable calls have no fixed Call 1/2/3 slots but browser storage is finite. Nothing in this audit clears localStorage, deletes records or migrates stored values.

Writes re-read storage and recheck actor/organization/permissions. Storage events synchronize tabs at the same origin; Web Locks serialize where available. The fallback queue only serializes within its JavaScript context and cannot guarantee cross-tab transactions. Multi-key conversion is recoverable, not atomic. A quota failure after a server customer save can leave a record requiring manual link recovery.

Same-origin localStorage is readable by same-origin scripts and by someone with browser access, regardless of app route guards. Organization-prefixed keys prevent accidental application mixing, **not secure tenant storage**. Use fictional demo data only. Distinct frontend hosts, ports, browser profiles and devices have separate local data. Authentication tokens are memory-only and are not saved in either key.

Django's tenant manager, JWT organization membership and serializer relationship querysets are the live security boundary: `backend/apps/core/{models.py,tenancy.py,viewsets.py}`, `backend/apps/accounts/authentication.py`, `backend/apps/sales/serializers.py`. Browser fixture tests do not prove deployed cross-tenant protection.

## Money and state consistency

Example for one booking worth **1,000**:

| Receipt | Demo decision | Effect |
| --- | --- | --- |
| Cash 200 | verified | Counts as verified collection and reduces issued receivable. |
| UPI 300 | rejected, reason retained | Remains in history; excluded from active receipts and verified collection. |
| Online 100 | pending Accounts | Reserves receipt capacity; does not count as verified collection. |

Verified amount = **200**. Booking value awaiting verification = **800**. Active recorded receipts = **300**. Capacity for another receipt = **700**. If a 1,000 invoice is independently issued, receivable = **800**. Draft/prepared invoices do not inflate issued receivables. These distinct figures must not be renamed as recognized revenue, profit or a bank balance.

Amounts use integer paise. Existing per-record/count bounds keep aggregate sums below JavaScript's safe integer ceiling. Tests cover invalid/zero/excess amounts, partials, repeated submission/decisions, rejected replacement receipts, missing booking links, invalid dates and invoice transitions. Calculations were preserved, not rewritten. Dates use current browser/local-calendar conventions; production timezone/currency and period policy must come from agreed backend/analytics contracts.

## Remaining risks requiring teammates

**Sarvesh:** expose reviewed financial APIs; enforce maker/checker on rejection as well as verification/approval; atomic mutation+audit; database uniqueness/idempotency and optimistic concurrency; transaction-safe conversion; live invoice/receivable/history contracts and tenant/concurrency tests. Do not copy demo statuses into the internal two-stage finance workflow.

**Nihar:** date/currency policy and KPI definitions/coverage, including acquired prospects, conversion cohorts, follow-up completion, approved collections versus recognition. No reliable revenue/profit can be inferred from browser receipts.

See [end-to-end-workflow-audit.md](end-to-end-workflow-audit.md) for test results and exact changed files. Live organization/role switching, refresh, storage recovery and mobile acceptance remain manual checks in [manual-regression-testing.md](manual-regression-testing.md).
