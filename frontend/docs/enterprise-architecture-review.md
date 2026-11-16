# Enterprise architecture review

Reviewed 15 November 2026 on `integration/frontend-backend`. **EXISTING** means code exists, not that deployment was exercised. **PARTIAL** means implemented pieces lack a complete product/integration contract. **PROPOSED** means recommended work, not an API available today. **BLOCKED** means a named dependency prevents integration.

Scope: repository inspection plus frontend execution only. Backend, ingestion, analytics, automation, database and root files were read only. The earlier 28-path Sales change set was present at entry and preserved. No active merge or staged changes were present; no Git state was changed.

## Existing system and data flows

| Status | Layer | Evidence and actual behavior |
| --- | --- | --- |
| EXISTING | React/Vite/TypeScript/Tailwind | `frontend/package.json`, `frontend/src/app/router.tsx`, `frontend/src/layouts/AppShell.tsx`, `frontend/src/styles/globals.css`: shared shell, guarded live routes, separate public samples, forms/tables/charts/tokens. No new dependencies in this pass. |
| EXISTING | Authentication/tenant context | `backend/apps/accounts/views.py`, `authentication.py`, `tokens.py`: organization registration creates CEO + trial; login selects an active membership; JWT binds organization; each authenticated request rereads active membership/current role. |
| EXISTING | CRM API | `backend/apps/sales/urls.py` registers only `leads`; `backend/apps/customers/urls.py` registers customers. Both use `backend/apps/core/viewsets.py` with resource permissions/license and tenant-aware managers. |
| PARTIAL | Operational finance | `backend/apps/sales/models/deal.py`, `backend/apps/finance/models/payment.py`, `backend/apps/finance/services.py`: Deal/DealPayment and transactional payment services exist internally. Finance URLs are empty; no Deal serializers/viewsets/routes. |
| EXISTING | Browser Sales/Accounts/CEO demo | `frontend/src/features/sales/workflow/store.ts`, `frontend/src/features/finance/invoices/model.ts`, `frontend/src/features/dashboard/live/ceoPerformance.ts`: organization-local bookings/receipts/reviews/invoices and projections. Single-decision demo review is not Django's two-stage verification/approval. |
| PARTIAL | Prospect journey | `frontend/src/features/sales/prospects/services.ts` composes supported customer POST and Lead.customer PATCH with local recovery; `journey.ts` stores interactions/references, not duplicate live prospects. Missing backend conversion/interactions prevents atomic cross-device behavior. |
| EXISTING | Historical analytics prototype | `app.py`, `engine/ingestion.py`, `standardization.py`, `dataset.py`, `reconciliation.py`, `comparison_engine.py`: Excel/CSV → raw sheets/hash/lineage → mapping/cleaning/month resolution → in-memory report tables → checks/MoM/YoY/charts. Not a Django ingestion service. |
| PARTIAL | Automation prototype | `outbound_campaign.py`, `engine/email_templates.py`, `engine/workflow_automation.py`, `engine/payment_reminders.py`: local SQLite audience + Make webhook sender, prompt contexts, stateless dispatcher and reminder planner. No tenant/event/notification integration with Django. |
| BLOCKED | Reporting/event infrastructure | `backend/apps/integrations/analytics/urls.py`, `automation/urls.py`, `models/outbox_event.py`, `events/services.py`, `events/tasks.py`, `backend/apps/notifications/models.py`: empty URL lists or docstring scaffolds. Celery configuration exists in `backend/config/celery.py`; it does not prove a working job. |

### Important relationships

**EXISTING:** global `User` → `Membership(user, organization, role, is_active)` → `Organization`. Unique user/organization pair; one business role per membership. `Lead` has nullable Customer and assigned User. Customer is tenant-scoped. `Deal` requires Customer and salesperson, but has no prospect link or booking lifecycle. `DealPayment` belongs to Deal and carries recorder, submitter, verifier, approver/rejecter and timestamps. TenantModel adds organization, creator, timestamps and soft deletion. Invoice/refund/ledger/order/booking files are scaffolds, not working domain models.

**EXISTING:** financial demo key `analytical-crm:demo-sales:v1:<org>` retains version-3 data and relationships. Prospect-demo key `analytical-crm:demo-prospects:v1:<org>` contains append-only interactions/recovery links. Exact live customer UUIDs are retained where available. No browser-data upload or automatic migration is implemented.

## Verified routes and role UX

Existing APIs: `POST /api/v1/auth/register-organization/`, `POST /api/v1/auth/login/`, `POST /api/v1/auth/refresh/`, `GET /api/v1/auth/me/`; customer and lead list/create/retrieve/update/delete through `/api/v1/customers/`, `/api/v1/customers/{id}/`, `/api/v1/leads/`, `/api/v1/leads/{id}/`. List pagination supports `page`/`page_size`; Lead supports `status`. Do not send speculative financial, search, relationship or reporting query contracts.

| Role | Existing home / focused routes | Current boundary |
| --- | --- | --- |
| CEO | `/live/dashboard`; permitted drill-downs | LIVE customer/prospect status counts; separate DEMO finance/period charts. Recognized revenue/profit/department analytics blocked. |
| Sales | `/live/sales`; `/prospects`, `/prospects/:id`, `/bookings`, `/bookings/new`, `/customers/:id` beneath Sales | LIVE CRM; DEMO calls/finance; partial live customer linking after local booking confirmation. |
| Accounts | `/live/finance?view=payments`, `view=invoices`, `view=receivables`; CRM read | Organization-local demo review/invoicing only. Backend services are not callable here. |
| Operations | `/live/operations`; permitted customer read | Connected identity and explicit fulfilment dependency state. No live handoff/task records. |
| Admin | `/live/settings`; CRM/Prospect access when permitted | Connected identity and explicit user-management dependency state; no financial access by administrative status alone. |

Evidence: `frontend/src/features/auth/live/navigation.ts`, `moduleAccess.ts`, `RequireModuleAccess.tsx`, `LiveWorkspacePage.tsx`, `LiveRoleWorkspacePage.tsx`, `backend/apps/rbac/policy.py`. Modules without a confirmed permission mapping are CEO-only placeholders. `/live/dashboard` redirects non-CEO users to their allowed home. `/dashboard`, `/sales`, `/finance` remain separate public demos; their presence never means live integration.

**EXISTING:** frontend tokens are memory-only. `/me` establishes identity, focus/interval/manual refresh checks capabilities, safe GETs can retry after rotating refresh, mutations are never automatically replayed. Sign-out is local; no server logout/revocation API exists. Hidden/suspended protected views and revision keys prevent stale permission forms from remaining actionable (`frontend/src/features/auth/live/session.ts`, `SessionProvider.tsx`).

## Critical findings, ranked

| Priority / status | Finding and evidence | Required response |
| --- | --- | --- |
| P0 / PARTIAL | `reject_payment` checks Accounts role/state/reason but not recorder/submitter identity; `verify_payment` and `approve_payment` do. A former Sales maker promoted to Accounts could reject their own submission through an internal caller. No exposed REST exploit was tested. | Sarvesh: deny maker/submitter rejection server-side before exposing finance; test promotion and every reject stage. Frontend already denies demo self-review and cannot secure Python services. |
| P0 / PARTIAL | Generic CRM `perform_create/update/destroy` save then log, without an explicit atomic block in `backend/apps/core/viewsets.py`; inspected settings have no request-wide atomic switch. Audit failure may leave a saved record without its expected audit. | Wrap domain mutation/audit in one transaction; test rollback. Payment services already use atomic blocks and locks. |
| P0 / PARTIAL | `backend/apps/finance/migrations/0001_initial.py` references Deal/Organization but declares only the user dependency; no fresh DB migration run was authorized. | Backend must inspect/add correct graph dependencies and prove fresh-install/upgrade behavior in its own isolated tests. Do not alter the local database to investigate. |
| P1 / PARTIAL | Service role checks alone do not establish active membership, tenant binding, license or field validation for future callers; `_clean_amount` quantizes, with no complete API serializer contract for finite/precision/date checks. | Verified request membership/context, strict decimal/date/reference serializers, service invariant checks and PostgreSQL concurrency tests. |
| P1 / BLOCKED | No API for deals/payments/interactions/conversion/invoices/receivables or directory. Browser workflows cannot become live by pointing at Python filenames. | Implement minimum reviewed contracts in the backend roadmap, then explicit adapters. Never silently combine/import demo figures. |
| P1 / PARTIAL | Registration equates initial business CEO with setup authority; models have no separate ownership protection or tenant user provisioning. | Separate ownership capability from business role and tenant Admin. Protect last active owner; do not grant customer admins Django staff privileges. |
| P1 / PARTIAL | Organization stores currency/timezone, but `/me` exposes only its ID/name; financial demo uses INR and browser-local calendar logic. | Agree exposed organization/report metadata before international live finance integration. Do not reinterpret demo history using an assumed organization currency or timezone. |
| P1 / PARTIAL | Analytics dataset merge replaces a report-type/month bucket by upload order; no tenant/import persistence or transaction reconciliation. | Versioned, approved imports and stable external-ID reconciliation. Never upsert operational customers/payments by worksheet name. |
| P1 / PARTIAL | Campaign audience is root SQLite without organization IDs; event/outbox/notifications are not implemented. | Quarantine prototype audience from enterprise truth; use scoped authoritative IDs, durable outbox/delivery dedupe. No real sends in this review. |
| P2 / EXISTING fix | Sync validation exceptions could strand native Web Locks in the tested Node implementation. | This pass normalizes locked callbacks to promises and tests failed-write recovery. |
| P2 / EXISTING fix | Re-linking the same customer could rewrite the booking's stored name snapshot. | This pass makes already-linked identity idempotent; notes/payments/amounts stay unchanged. |

`backend/tests/test_core_flows.py` contains real auth/tenant/license/audit tests, but finance/sales per-app test files are empty. The audit test expects `PermissionError` while `backend/apps/audit/models.py` raises its own `ImmutableError(Exception)`; this is a code-inspected expectation mismatch, not an executed failure/pass. No coverage percentage is claimed.

## Recommended target (all dashed edges PROPOSED)

```mermaid
flowchart TD
  R[React role workspaces] -->|EXISTING JWT + customer/prospect APIs| D[Django REST API]
  D -->|EXISTING tenant managers| O[(Operational database)]
  R -->|EXISTING DEMO only| L[(Browser workflow storage)]
  S[Streamlit uploads] -->|EXISTING| P[Python ingestion / standardization / reconciliation]
  P -->|EXISTING in-memory| H[Historical Streamlit reporting]
  D -.->|PROPOSED secure import jobs| P
  O -.->|PROPOSED read-only operational facts| P
  P -.->|PROPOSED approved versioned datasets| C[(Curated analytics storage)]
  C -.-> K[Django KPI and reporting selectors]
  K -.->|PROPOSED authorized reporting API| R
  K -.-> B[Evidence-based business recommendations]
  B -.-> R
  D -.->|PROPOSED same-transaction events| X[(Durable outbox)]
  X -.-> W[Worker / automation handlers]
  W -.-> N[(Notification / delivery history)]
  N -.->|PROPOSED scoped notification APIs| R
```

**PROPOSED:** keep one Django deployment/API boundary, the existing operational DB and pure Python analytics/automation modules. Start with a DB-backed worker/outbox dispatcher; use existing Celery/Redis only when hosting/operations justify it. Separate services/queues can come later. Use modular ownership and capability-aware workspaces as enterprise principles; no external product's interface or permissions are assumed.

## Source-of-truth matrix

| Entity | Current status / owner | PROPOSED authoritative exchange |
| --- | --- | --- |
| Prospect | EXISTING Django Lead | Retain internal Lead name/UUID; frontend says Prospect; events reference this ID. |
| Interaction/follow-up | PARTIAL local demo | Django append-only interaction + scheduled task; browser uses API results, not a second master. |
| Customer | EXISTING Django Customer | Single tenant customer UUID; reviewed link/match records for external sources. |
| Booking | PARTIAL Django Deal shape / local demo | Extend Deal with reviewed prospect/status relationship; do not also create an unrelated orders.Booking CRM ledger. Fulfilment can reference Deal. |
| Payment | PARTIAL Django DealPayment internal / local demo | Django transactions, states and audit; clients render server balances/decisions. |
| Invoice | BLOCKED server / DEMO browser | Backend invoice, lines/allocations/status/numbering; no browser legal invoice authority. |
| Analytics dataset | EXISTING in-memory imports; no durable tenant dataset | Versioned raw/curated import stores, immutable provenance, explicit approval. |
| KPI result | PARTIAL historical/local projections | Versioned calculation output + source/as-of/coverage metadata; operational and imported scopes remain distinct. |
| Automation event | BLOCKED; dispatcher input exists | Domain transaction writes durable versioned outbox event; worker never trusts a browser demo action. |
| Notification | BLOCKED | Django scoped notification + delivery attempts; worker owns delivery state, frontend owns read/display interaction. |

Ownership follows the user's team assignment, not Git author inference: Sarvesh owns Django contracts/security, Nihar calculation/curation, Tejas automation behavior/delivery, Pranav adapters/workspaces. Atharv confirms navigation and UX. Detailed acceptance and dependencies are in the five companion documents.
