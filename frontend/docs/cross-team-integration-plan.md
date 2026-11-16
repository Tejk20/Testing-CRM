# Cross-team integration plan

15 November 2026. EXISTING = inspected implementation; PARTIAL = incomplete integration; PROPOSED = agreed work needed; BLOCKED = missing prerequisite. Team ownership follows the project assignment, not filenames/authorship inference. API/event proposals here are not frontend bindings.

## API and event contract matrix

| Status / feature | Owner | Existing implementation | Required endpoint/event | Consumer | Core contract | Security | Blocker | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EXISTING Auth/identity | Sarvesh | JWT, active membership, current role | `POST /api/v1/auth/login/`, `/api/v1/auth/refresh/`; `GET /api/v1/auth/me/` | All React workspaces | Wrapped tokens/identity/permissions; no unrestricted role picker | Memory-only frontend tokens; server tenant/membership lookup | Server logout/activation/admin contracts missing | P0 preserve |
| EXISTING Registration | Sarvesh | Organization + CEO + trial | `POST /api/v1/auth/register-organization/` | Live registration | Organization + tokens; separate `/me` success | Server business role; no platform staff grant | Separate Owner and last-owner policy absent | P1 |
| EXISTING CRM | Sarvesh / Pranav | Customer/Lead CRUD and frontend adapters | `/api/v1/customers/`, `/api/v1/customers/{id}/`, `/api/v1/leads/`, `/api/v1/leads/{id}/` | Prospect Master/customer screens | Actual serializer fields; page/page_size/status | Active tenant, RBAC/license, relationship validation | No global search/directory/transactional conversion | P1 |
| PARTIAL Calls/follow-ups | Sarvesh / Pranav | Browser append-only history | PROPOSED `/api/v1/leads/{id}/interactions/`, `/api/v1/followups/`; `prospect.followup_due` | Sales; Tejas | IDs, actor, occurred/due/completed times, append history/version | Assignment-scoped tenant writes; no foreign employee choices | Persisted interaction/task entities | P1 |
| PARTIAL Booking | Sarvesh | Deal model, no API; browser workflow | PROPOSED `/api/v1/deals/`, `/api/v1/deals/{id}/confirm/`; `booking.confirmed` | Sales, Operations, reporting | Prospect/customer linkage, total/currency, lifecycle/version | Sales assignment and tenant FKs | Existing required Customer conflicts with pre-conversion booking | P1 |
| PARTIAL Conversion | Sarvesh / Pranav | Customer POST + Lead PATCH composed with local recovery | PROPOSED `/api/v1/leads/{id}/convert/` | Sales | Confirmed deal + reuse/create customer; one committed result | Current role, same-tenant IDs, duplicate policy, idempotency | Transactional conversion/candidate match contract | P1 |
| PARTIAL Payments | Sarvesh | DealPayment and services; local demo in React | PROPOSED `/api/v1/deal-payments/`, `/{id}/submit/`; `payment.submitted` | Sales, Accounts, Tejas | Decimal amount, CASH/UPI/ONLINE, reference/date, canonical state/metadata | Server role/own Deal/balance/unique reference, mutation audit | REST serializers/routes, finite/precision validation | P1 |
| PARTIAL Accounts decisions | Sarvesh / Pranav | Internal verify/approve/reject; simplified browser demo | PROPOSED `.../{id}/verify/`, `/approve/`, `/reject/`; corresponding payment events | Accounts, Sales, CEO | VERIFIED distinct from APPROVED, actor/time/reason/version | Independent verifier/approver; maker cannot decide | Fix self-rejection and add backend tests before exposure | P0/P1 |
| BLOCKED Invoices/receivables | Sarvesh + Accounts policy | Browser demo, server scaffolds | PROPOSED `/api/v1/invoices/`, transitions/preview; `/api/v1/receivables/`; `invoice.issued` | Accounts; CEO/Sales limited projections | Issued obligation, allocations, document/aging state | Independent issue policy, exact amounts, immutable corrections | Models/services/document/ledger policy | P2 |
| BLOCKED Customer financial history | Sarvesh | Live profile + separate demo history | PROPOSED `/api/v1/customers/{id}/history/` | Sales/Accounts | UUID relationships; permission-filtered sections/canonical balances | Customer-read alone does not authorize all finance | Payments/invoices + section-level policy | P1/P2 |
| PARTIAL CEO metrics | Sarvesh / Nihar / Pranav | LIVE CRM count calls; separate demo finance | EXISTING Lead/customer list count metadata; PROPOSED `/api/v1/reports/ceo/` | CEO | Snapshot/as-of, metric definition, unit/source/coverage | CEO + granular resources; no cross-source total | Authoritative reporting/recognition/allocation contracts | P2 |
| PARTIAL Historical analytics | Nihar + Sarvesh hosting | Streamlit in-memory ingestion/standardization/reconciliation/MoM/YoY | PROPOSED `/api/v1/integrations/analytics/imports/` and reporting publication | CEO/analysts | Raw provenance, import/mapping/dataset/calculation versions, quality | Tenant upload/read/review policy; no operational overwrite | Durable jobs/curation/API | P2 |
| PARTIAL Automation | Tejas + Sarvesh events | Stateless dispatcher/planner; separate SQLite campaign sender | PROPOSED durable outbox + event envelope; no active delivery endpoint | Worker handlers | event/org/aggregate IDs/version/time; delivery dedupe key | Server events only; scoped recipients/secrets | Outbox/delivery persistence and authentic triggers | P3 |
| BLOCKED In-app notifications | Sarvesh / Tejas / Pranav | Backend scaffolds; no live notification UI API | PROPOSED `/api/v1/notifications/`, `/unread-count/`, `/{id}/read/` | Role workspace topbar/feed | Recipient-scoped content/status/link; paginated reads | Active tenant/recipient; linked record permissions | Recipient rules, durable notification model | P3 |
| BLOCKED Operations handoff | Sarvesh + Operations policy / Pranav | Connected-role placeholder only | PROPOSED fulfilment resources referencing confirmed Deal; `booking.confirmed` | Operations / CEO | Work owner/due/status/history, not duplicated booking/customer masters | Work assignment and tenant scope | No operational models/APIs | P2 |

Exact existing contracts come from `backend/config/api_v1.py`, `backend/apps/accounts/urls.py`, `backend/apps/customers/urls.py`, `backend/apps/sales/urls.py`. Empty finance/integration routes are not endpoints. Proposed details/errors/tests are centralized in [backend-development-roadmap.md](backend-development-roadmap.md), [analytics-development-roadmap.md](analytics-development-roadmap.md) and [automation-development-roadmap.md](automation-development-roadmap.md).

## Ownership and work that can proceed independently

- **EXISTING / Pranav:** role-aware shell/login, Prospect Master, confirmed-booking customer-link composition, local financial workflow and source-separated CEO charts. This pass fixes bounded shared reliability issues; no new live endpoint is inferred.
- **PROPOSED / Pranav:** preserve page/layout components; keep server transport/decoders in adapters and demo stores explicit. After each confirmed contract, add the corresponding adapter and canonical state mapping; invalidate affected queries after committed mutation and propagate rejected/uncertain outcomes. Backend creates IDs/actors/status/balances. Do not silently convert browser data to live data. Auth/role/navigation/testing can improve independently; live invoice/notification actions cannot.
- **PROPOSED / Sarvesh:** P0 finance guard + transactional audit/migration/test baseline; prospect interactions/directory, Deal lifecycle/conversion, payment REST, independent review, invoice/allocation/reporting and outbox. Provide small canonical success/error fixtures and resource/role contracts before frontend integration.
- **PROPOSED / Nihar:** pure parsing/quality/regression fixtures, versioned dataset/KPI definitions and evidence-based reporting. Agree financial recognition/date/coverage with Accounts/Sarvesh. No analytics-owned operational customer database.
- **PROPOSED / Tejas:** template rendering/dry-run, recipient/planner behavior and retry/dedupe tests. Wait for real committed events and notification storage before wiring sends. Backend facts, not browser demos, drive automation.
- **PROPOSED / Atharv + business owners:** approve role journeys, ownership/admin separation and status terminology. Accounts confirms verify/approve/issue/reversal/receivable policies; Operations confirms fulfilment tasks. Neither design nor a general wildcard substitutes for server authorization.

## Ranked development decisions

Ranks are architectural judgment, not measured effort estimates. High dependency/correctness importance is prioritized; effort/regression risk guides slice size, not removal of required security work.

| Status / priority | Task | Business value | Dependency importance | Security/correctness | User impact | Effort | Regression risk |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PROPOSED P0 | Maker self-reject denial, tenant binding, audit atomicity, clean migration/test baseline | High | High | Critical | High | Medium | High: cover before exposing |
| PROPOSED P1 | Deal/prospect relationships, atomic conversion, interactions and candidate search | High | High | High | High | Medium/high | Medium: preserve IDs/history |
| PROPOSED P1 | Payment/Accounts REST slice + explicit two-stage UI | High | High | Critical | High | Medium | High: side-by-side demo/live |
| BLOCKED P2 | Invoice/allocation/receivables/history and operational CEO aggregation | High | High | High | High | High | High: signed-off definitions |
| PROPOSED P2 | Provenance/versioned imports and deterministic KPI publication | High | Medium | High | Medium | Medium/high | Medium: no source overlap |
| PROPOSED P3 | Outbox → in-app notification → controlled reminders | Medium/high | Medium | High | Medium | Medium | Medium: no real test recipients |
| BLOCKED P4 | Projections/anomaly/consulting layer | Potential high | Low for Sprint 2 | High evidence burden | Later | High | High until backtested |

## PROPOSED integration checkpoints

1. **Contract checkpoint:** owner supplies route/serializer/envelope/status enum, permissions/license/object scope, field validation/error matrix, idempotency/version rules and example fixtures. Mark it PROPOSED until registered and tested. Verify schema docs against actual routes.
2. **Backend security checkpoint:** isolated backend tests show role-change/self-review/tenant/concurrency/audit rollback behavior. Backend team owns migration/setup in its disposable environment; this frontend audit does not authorize changes to the current DB.
3. **Frontend slice checkpoint:** accepted adapter + decoder tests, loading/error/empty/unauthorized states, exact LIVE label and retained explicit DEMO source. Mocked tests are not proof of working deployment.
4. **Cross-role checkpoint:** approved fictional tenant: Prospect → calls → confirmed Deal → atomic conversion → Sales payment → Accounts verify → independent approve/reject → Sales state → authorized CEO. Test partial payment, repeat/unknown response, role revocation, refresh, tenant B and browser storage separation.
5. **Finance/reporting checkpoint:** server balance/allocations reconcile to issued obligations and approved receipts; KPI versions/date/currency/coverage agreed with Nihar. No booking/revenue substitution or demo/live sum.
6. **Automation checkpoint:** rollback emits nothing; duplicate/replayed event yields one scoped internal notification; paid/rescheduled work suppresses stale reminders. External delivery is separately approved and sandbox-only until accepted.

## Next five actions

1. **PROPOSED — Sarvesh:** fix/test rejection self-review, service tenant binding, audit transaction and migration graph; publish actual finance permission rules.
2. **PROPOSED — Sarvesh + Pranav:** agree Deal pre-customer confirmation and atomic conversion, then expose the smallest authenticated Deal/payment/review slice with fixtures.
3. **PROPOSED — Nihar + Accounts:** sign off metric/receipt/obligation/date/currency definitions and a reproducible expected-results dataset; prioritize authoritative historical reports.
4. **PROPOSED — Pranav + Atharv:** manually validate existing Sales/Accounts/CEO flows and these frontend fixes; integrate one verified API slice at a time without importing local demo transactions.
5. **PROPOSED — Tejas + Sarvesh:** define the durable event envelope and one payment-submission internal-notification slice; defer customer sends/advanced AI until source/state/idempotency are proven.

**BLOCKED release acceptance:** financial REST APIs, production-safe conversion, invoices/allocations, tenant provisioning/ownership, approved analytics publication and durable notifications are not live. Six frontend documents and passing frontend tests do not remove those blockers. Stop for manual verification; no merge/stage/commit/push is part of this handoff.
