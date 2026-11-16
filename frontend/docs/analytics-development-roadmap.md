# Analytics development roadmap — Nihar

15 November 2026. Python code/tests were inspected only, never imported or executed. Every item is labelled EXISTING, PARTIAL, PROPOSED or BLOCKED. Proposed formulas are definitions to agree, not financial figures or newly integrated React metrics.

## EXISTING pipeline and limits

| Status | Code evidence | Actual output / limitation |
| --- | --- | --- |
| EXISTING | `engine/ingestion.py`: `validate_file`, `ingest_bytes`, `read_csv_sheet`, `detect_header` | `.xlsx`, `.xlsm`, `.csv`; default 30 MB limit, SHA-256, raw `header=None` sheets, header scan, Excel file/sheet/row lineage. CSV tries UTF-8 BOM/CP1252/Latin-1 and sniffs separators. Error text still says xlsx in places; old implementation notes omit newer CSV support. |
| EXISTING | `engine/schema.py`, `standardization.py` | Six report schemas: vertical, service, staff, customer, new_clients, quality. Exact/alias/fuzzy header mapping (threshold 88), required-field blocking, known travel vertical aliases with unknown names retained. |
| EXISTING | `engine/standardization.py`: numeric/text/structured/passthrough cleaning | Currency-marked numbers, commas, percent and parenthesized negatives parsed; unknown/missing stays NaN. Totals/blank-label/exact-duplicate rows excluded with actions; conflicting row keys flagged. Merged vertical cells filled under stated assumption. Reported versus calculated margin provenance retained. Units such as lakhs are warned about, **not rescaled**. |
| EXISTING | `engine/periods.py` | Calendar-month resolution, day-first dates/Excel serials, found/unparsed/conflict/absent states; fiscal/YTD handling deferred. Ambiguous dates can remain undated rather than being invented. |
| EXISTING | `engine/dataset.py`: `merge_files`, `dashboard_frames` | One in-memory table per report type; latest uploaded source wins a whole report-type/month bucket. Header comparison columns have lower priority than real period data. Removing uploads removes rows. This is not a durable transaction upsert. |
| EXISTING | `engine/reconciliation.py` | Staff/service totals versus vertical summaries, reported/calculated margin, duplicate-key flags; period-specific PASS/REVIEW/Cannot check and source row references. Amount tolerance max(1, 0.1% of summary); margin 0.15 percentage points. These are screening tolerances, not signed-off accounting policy. |
| EXISTING | `engine/comparison_engine.py`, `app.py` | Profit MoM/YoY for actually loaded comparison periods, dated monthly sales/profit series and contiguous-history readiness. Streamlit CEO, ticketing/holidays/visa, staff, financial performance/validation, customer/new-business, quality and intake views. Aggregate margin is total profit / total sales, not an average of row margins. |
| PARTIAL | `app.py`: `rules_based_insights` | Deterministic observations on contribution, margins and quality. Not LLM recommendations or forecasts. Uploaded reported sales/profit are not validated recognized operational revenue. |
| BLOCKED | `engine/forecasting.py`, `ai_advisor.py`, `insights.py`, `sales_engine.py`, `customer_engine.py`, `staff_engine.py`, `target_engine.py`, `lead_engine.py` | Empty files; no forecasting, operational analytics or model-evaluation implementation. `database/db.py`, `history.py`, `models.py` are also empty. |
| BLOCKED | `backend/apps/integrations/analytics/urls.py`, `views.py`, `services.py` | Empty route list/docstrings. React cannot access Python outputs via an existing analytics API. |

**PARTIAL tests:** `tests/test_ingestion.py` covers raw Excel ingestion/header/hash/duplicate detection; `tests/test_standardization.py` covers period/number handling, 24 seeded months, cleaning/nulls, planted discrepancies, comparison precedence and removal behavior. `tests/test_reconciliation.py` and `tests/test_sales.py` are empty. No current CSV-specific, tenant-persistence, KPI-authority, forecasting or operational reconciliation suite was found in these files. These tests were not run in this task; no coverage percentage or pass count is claimed.

**PARTIAL coverage risk:** `engine/reconciliation.py` skips an individual vertical when its detail rows are absent, and `sum(min_count=1)` does not prove every expected row/value is present. A PASS on emitted checks is not full-report reconciliation. **PROPOSED:** explicit per-vertical missing-detail and partial-numeric-coverage results, associated KPI coverage metadata and suppression of authoritative totals when material coverage is missing. Add tests where one vertical/detail metric is absent rather than only testing an entirely missing detail table.

## PROPOSED ingestion → curation architecture

```mermaid
flowchart LR
  U[Authorized upload] --> V[Validate format / resource limits]
  V --> R[(Immutable raw file + tenant + hash)]
  R --> M[Map headers / periods / units]
  M --> C[Clean to staging]
  C --> Q[Quality checks + reconciliation]
  Q --> A[Reviewer approval / quarantine]
  A --> S[(Versioned curated facts)]
  S --> K[Deterministic KPI calculations]
  K --> P[Django reporting publication]
```

1. **PROPOSED upload/validate:** Sarvesh owns authorized upload/job/storage endpoints; Nihar owns parser/result contracts. Validate MIME/signature/size, sheet/cell/decompression limits, encoding, structure and supported content without executing macros or formulas. Store original bytes immutably outside public assets with scoped access and retention rules. Do not expose raw technical parser diagnostics to end users.
2. **PROPOSED provenance:** import ID, organization ID from verified request context, uploader, source-system ID, original filename/hash, upload time, parser/schema/mapping versions, declared full-snapshot/delta mode, period/currency/unit/timezone, row identity and lineage. Preserve rejected rows/column mappings and cleaning reasons alongside output.
3. **PROPOSED mapping/cleaning:** reuse existing pure functions; remove any need to import `app.py`. Preview uncertain mappings, dates, business categories and units; require explicit approval for fuzzy/period-conflict/unit rescaling decisions. Move travel-specific category mappings into tenant configuration, retaining current SunRaj defaults as a preset.
4. **PROPOSED matching:** maintain tenant-scoped external-ID mapping tables to existing Customer/Deal/Payment IDs. Email/phone/name are candidate evidence, never an unreviewed identity merge. Aggregate vertical reports cannot be reconciled to individual receipts without transaction IDs/scope. Keep unmatched rows quarantined for review.
5. **PROPOSED reconciliation:** technical checks (required fields, key uniqueness, date/decimal validity), source-vs-detail totals, currency/unit coverage and operational matching. Flag difference reasons: timing, refund, currency, missing transaction, overlap and scope. Never overwrite approved Django operational records from an untrusted upload.
6. **PROPOSED recurring imports:** idempotency on organization + source + file hash + parser/mapping version. Exact repeat reuses the job. A revised monthly full snapshot supersedes an earlier *version* after approval; retain both. A delta requires stable external transaction IDs and audited upsert/version rules. No transaction ID → accept only explicitly classified snapshot data, not incremental transaction updates. Re-running calculations must not double count old/new versions.
7. **PROPOSED publication:** publish immutable curated dataset/calculation version and quality/coverage summaries. Preserve missing as null/unavailable, not zero. Approved dataset change invalidates reporting caches; the API records freshness and reproducibility.

## PROPOSED source separation and identifiers

| Class | Authoritative owner | Rules |
| --- | --- | --- |
| Operational facts | Django/Sarvesh | Prospect/customer/deal/payment/invoice UUIDs, org ID and authoritative state/actor/time; read through approved selectors/snapshots, never write them from analytics. |
| Imported historical facts | Tenant-owned immutable import | External source/batch/row identifiers, period/currency/unit and full lineage. They do not become verified receipts just because they are present in Excel. |
| Curated analytical facts | Versioned tenant dataset, Nihar's calculation pipeline | Approved mappings/reconciliation and stable source fact IDs. A fact may reference operational IDs after verified matching. Preserve corrections as new versions. |
| Published KPI results | Django reporting API over curated/operational selectors | Metric definition version, calculation ID, source set, period/as-of, coverage/quality, null reason, unit, filters and permitted drill-down. No unlabelled sum across imported and operational sources. |

Overlap policy: establish a cutover date/source scope per dataset. If historical imports overlap operational activity, either exclude that period from one source or reconcile by stable fact ID. Different aggregate granularity cannot safely be deduplicated by value/name. Demo localStorage is never an analytical source of record.

## PROPOSED KPI catalog

Common filters on every row: verified organization, explicit date range/as-of, source class and currency; add salesperson/department/customer only where the underlying schema supports it. Never combine currencies without an approved FX source/date policy. Server time and the organization timezone define boundaries.

Profiles complete each row's refresh/visibility/quality contract:

- **S:** Sales sees assigned/authorized scope; CEO organization aggregate. Refresh after committed operational changes, cached reporting target 30–60 seconds once implemented. Requires canonical IDs, valid assignment/history and no deleted/duplicate source facts.
- **F:** Accounts authorized financial scope; CEO aggregate; Sales only explicit own-customer projection. Same refresh target as S. Requires approved state semantics, exact decimals, allocation/reversal reconciliation, currency and complete period coverage.
- **I:** CEO and approved analysts; employee detail requires an explicit capability. Refresh on successful *approved* import/recalculation. Requires dataset version, unit/currency/period consistency and visible unresolved quality exceptions; not operational verification.
- **O:** Operations own/department scope and CEO aggregate. Refresh on authoritative fulfilment changes; requires stable work IDs, owner, due/state/completion history. Currently BLOCKED on Operations models/APIs.

Every row below is **PROPOSED** unless marked PARTIAL. Fields/formula, date/filter, source/profile and limitation jointly define the KPI; none is a new live React metric.

| Status / KPI | Definition / required fields | Date basis and additional filters | Source/profile; limits |
| --- | --- | --- | --- |
| PARTIAL Total prospects | Count distinct active Lead IDs in authorized scope | Current as-of; status/assignee | Django Lead, S. Current frontend uses list count metadata, no historical snapshot reconstruction. |
| PROPOSED New prospects | Count Lead IDs with created_at inside interval | created_at, source/assignee | Django Lead, S. Different from current `status=new` count. |
| PROPOSED Conversion rate | Converted cohort Leads / eligible Leads created in cohort ×100, with defined observation cutoff | created_at cohort + converted_at, assignment/source | Conversion history, S. Customer link alone or status=won is insufficient; zero denominator → unavailable. |
| PROPOSED Follow-up completion | Due tasks completed by cutoff / due tasks in interval ×100; on-time completion separately | due_at/completed_at + task status/actor | Follow-up tasks, S. Local latest-call schedule is not authoritative task completion. |
| PROPOSED Overdue follow-ups | Open follow-up tasks with due_at < as_of | as_of, owner/priority | Follow-up tasks, S. Due today differs from overdue; cancelled/completed excluded. |
| PROPOSED Confirmed bookings | Distinct confirmed Deal IDs; sum approved booking values separately | confirmed_at for conversion activity, deal_date for booked-date report; salesperson | Deal lifecycle, S. Exclude cancelled by defined as-of policy; booking value is not revenue. |
| PROPOSED Sales performance | Confirmed value/count by salesperson; target attainment only with valid targets | booking date basis above, employee/department | Deal + assignment/target history, S. No arbitrary performance score; current employee department model is not available. |
| PROPOSED Sales activity / response mix | Distinct interaction IDs and outcome counts/share | occurred_at, responsible user/method/outcome | Interaction events, S. Activity is not sales quality or proof of completion; exclude duplicate events. |
| PROPOSED Verified collections | Sum distinct payment amount currently VERIFIED or APPROVED, with reversals handled by policy | verified_at cohort/as_of, mode/customer | DealPayment, F. One payment counted once across status transition; verification is not final approval. |
| PROPOSED Approved collections | Sum finalized APPROVED receipt amounts less approved reversals | approved_at + reversal date policy | DealPayment + reversals, F. Final collection metric recommended separately; refund/reversal model currently absent. |
| PROPOSED Outstanding receivables | Issued invoice obligation less approved allocated receipts/credits/reversals | as_of, due/aging/customer | Invoice + allocations/ledger, F. Never booking amount minus all recorded receipts; may differ from receipt capacity. |
| PROPOSED Invoice status | Distinct invoice counts/values per canonical status | issue/date/as_of explicitly selected | Invoice lifecycle, F. Draft/prepared documents excluded from issued receivables. |
| PROPOSED Payment delay | Distribution/median of approved allocation date minus due date; unpaid aging separately | invoice due_at + allocation settled_at | Invoices/allocations, F. Partial payments need weighted or tranche definition; avoid averages hiding overdue unpaid items. |
| BLOCKED Revenue/profit trends | Recognized revenue by recognition date; profit = recognized revenue − agreed costs; weighted margin = profit/revenue ×100 | recognition/cost period, department | Recognition/cost/ledger contracts, F. Cannot infer from bookings, receipts or uploaded labels. Zero revenue margin unavailable. |
| PARTIAL Imported sales/profit/margin | Sum approved reported sales/profit; margin=sum profit/sum sales ×100 | confirmed calendar period/vertical/service | Curated vertical/staff/service facts, I. Existing prototype calculations only; units/definition/coverage warnings remain material. |
| PROPOSED Pending work / fulfilment | Open work count; completed required items / required items ×100 per booking | as_of, due/department/owner | Fulfilment facts, O. Define cancelled/on-hold/optional items before denominator. |
| PROPOSED Completion / delays | Completed work due in cohort / due work; overdue open count and late completion duration | due_at, completed_at and status history | Fulfilment facts, O. No invented progress percentages; API/model missing. |
| PROPOSED Collection efficiency | Approved allocated amount against issued obligations due in interval / collectible obligations ×100 | invoice due cohort, allocation cutoff | Reconciled invoices/allocations, F. State credits/disputes/partial allocations; no collections/bookings ratio presented as efficiency. |
| PROPOSED Growth / sales trend | (Comparable current − prior)/prior ×100; absolute change alongside | same grain/calendar and coverage, org/department | S or F or I, explicitly separate. Prior zero/missing → no percentage; partial period comparison flagged. |
| PROPOSED Bottlenecks / organization summary | Stage queue size + median age/SLA breaches; summarize defined metrics, no single invented company score | state-entered/exited history and as_of | Lifecycle events, S/F/O as appropriate. Comparison requires matching status definitions and complete event history. |

## PROPOSED reporting/API strategy

Prefer **Django-hosted reporting endpoints**, with the existing Python engine reused behind selectors/jobs. One tenant/auth boundary and existing deployment are simpler than a new analytics service. CPU-heavy imports run outside request handling; Django stores job/result metadata. A separate service is justified later by measured scaling/isolation needs, not by the presence of `engine/`.

Suggested contracts, **not existing endpoints**:

- `POST /api/v1/integrations/analytics/imports/`: authenticated multipart upload with source/mode/mapping-version; server tenant, scoped upload capability and idempotency; returns import/job ID and validation state, not guessed KPIs.
- `GET /api/v1/integrations/analytics/imports/{id}/`: state, progress/error code, source hash/periods, mapping issues/reconciliation summary, version and permitted review actions. Safe 400/403/404/409 states; no raw PII/error traces.
- `POST /api/v1/integrations/analytics/imports/{id}/publish/`: approved mapping/period/version and review decision; one authorized publication, audited, concurrent approval conflicts safely.
- `GET /api/v1/reports/ceo/` and `/api/v1/reports/sales/`: confirmed filters/grain/source; `{calculation_id,definition_version,organization_id,source,dataset_versions,as_of,period,currency,coverage,quality,metrics,series,drilldowns}`. Metric value is decimal string/count/null with unit and unavailability reason. Financial operational and imported sections have separate totals.

Frontend adapter `frontend/src/features/dashboard/services/apiDashboardService.ts` requires explicit request/response mapping; it has no default endpoint. Reuse it only after agreement. Cancel stale requests, cache by tenant/permission/query/version, invalidate after commit/publication, show stale timestamp/error separately, and never fall back to demo or zero on live failure. Missing endpoint remains BLOCKED.

## Dependency-ordered roadmap / acceptance

| Phase / status | Independent work and prerequisites | Acceptance / proposed tests |
| --- | --- | --- |
| 1 PROPOSED Reliable history | Nihar can harden pure ingestion/curation contracts now; Sarvesh supplies import storage/job auth. Replace upload-order assumptions with explicit version/snapshot policy. | CSV encodings/quotes/ragged rows, XLSX limits, fuzzy collisions, unit/period review, duplicate/revised-month imports, null coverage, lineage and tenant isolation. No operational overwrites. |
| 2 BLOCKED KPI dashboards/comparisons | Agree catalog, authoritative fields/allocations with Sarvesh/Accounts; publish versioned reporting fixtures/API. | Golden datasets, exact-decimal totals, inclusive date/timezone/leap boundaries, zero/missing denominators, comparable-period coverage, role/source separation. |
| 3 PROPOSED Trends/projection pilot | Data quality/definitions stable; recommend at least 12 complete contiguous monthly points for a non-seasonal pilot and 24+ for evaluating annual seasonality. Existing readiness `layer3 >=12` is a heuristic, not model readiness. | Baselines last period, moving average and seasonal-naive where supported; expanding/rolling-origin evaluation with reserved holdout, MAE and scale-safe error measures; compare against naive. No random time split/leakage. |
| 4 BLOCKED Anomalies/risk | Stable historical patterns, reviewed thresholds and enough held-out labelled outcomes where applicable. | Validate false positives/precision, segment drift, missing-data behavior and review workflow; deterministic discrepancy flags remain distinct from predictive risk. |
| 5 PROPOSED Consulting summaries | Verified KPI evidence + approved recommendations catalogue; no paid AI integration. | Each recommendation carries metric IDs, calculation/dataset version, period, source, quality/limitations and measurable action. Human review, no invented causation. |

**PROPOSED forecast suppression:** hide projections for insufficient/gapped/unapproved history, inconsistent units/definitions, unresolved material reconciliation errors, structural breaks or failure to beat an agreed baseline. Show forecast horizon, method/version, backtest period/error and calibrated uncertainty; never promise a confidence band without validating its coverage. Thresholds and minimum history must be signed off per metric. Backtest refunds/negative adjustments and zeros explicitly.

**PROPOSED consultant capability:** deterministic rules first: slower follow-up completion → inspect task allocation; growing overdue obligations → review approved allocations/disputes; aged fulfilment queue → examine work handoffs. These are observations and suggested investigations, not proven causes. Separate KPI computation from any later generated prose. A future AI layer must consume only authorized evidence, disclose uncertainty, cite the calculation period and never create operational records or send advice externally without an approved workflow.
