# Analytics dependencies — Nihar

Status: **pending confirmation**. Current demo calculations are reference behavior, not approved production analytics definitions.

## Integration Phase 3 — CEO sources and periods

Inspected: `engine/dataset.py:dashboard_frames` exposes period-filtered vertical/service/staff/quality/customer frames to Python; `engine/comparison_engine.py` provides monthly sales/profit series, MoM/YoY profit comparisons and history readiness. Missing earlier periods remain unavailable; data is not interpolated. `app.py` uses these Python outputs directly. The forecasting module does not implement a callable forecast. Django's analytics URLs/views/serializers/services provide no supported HTTP endpoint. Therefore **no Nihar analytics is connected in React**; the existing `createApiDashboardService` stays unbound and `/dashboard` retains its separate sample.

The new live CEO panel calls only existing Django customer/prospect/status count contracts. These are LIVE operational CRM snapshots, not Nihar outputs or financial calculations. No currency is inferred from prospect estimates, and no employee ranking, recognized revenue, profit or comparable-period growth is invented.

| Phase 3 metric | Source and rule |
| --- | --- |
| Customer/prospect totals, current status counts | LIVE: API pagination count; Open = New + Contacted + Qualified; Won = current Won count |
| Period booked sales/count | DEMO: sum/count of saved bookings whose booking date is in the inclusive selected range |
| Period verified collections/count | DEMO: sum/count of currently verified receipts whose final verification date is in the selected range, using device-local date |
| Monthly activity chart | DEMO: group those dated booking/verification events by month; no interpolated months; latest 12 observed months shown, KPI totals retain the full selected range |
| Current issued receivables/overdue | DEMO: reuse Phase 2 `selectReceivables`, issued value minus verified linked-booking receipts, all dates; overdue uses current device-local date |
| Booking value awaiting verification | DEMO: original all-time booked value minus verified receipts, including uninvoiced bookings; not invoice receivables or Sales remaining receipt capacity |
| Sales/Accounts workload | DEMO: current booking/payment/invoice statuses across all saved records; no employee/department revenue or productivity inference |
| Revenue/profit, employee/department financial performance, Operations summaries, reconciliation, projections | BLOCKED; analytics outputs require confirmed accessible APIs |

Activity filters: all saved dates, month-to-date, last calendar month, inclusive last 90 days and validated custom range. CRM counts, current invoice balances, queues, coverage and recent workflow activity remain unfiltered. Empty activity is zero only for a valid loaded demo snapshot; unavailable scope/storage/API results are never zero-filled. Invalid custom ranges display validation feedback. Current balances are not historical as-of reporting.

Nihar: confirm accounting date/time-zone, recognition and collection rules, invoice versus booking receivables, costs/taxes/refunds/credits, aging, rounding/currency, comparable-period coverage and department/employee allocation. Supply source/provenance/validation/freshness metadata and output examples for complete, missing, empty, partial/rejected/replacement, multi-period and multi-organization cases. Coordinate a tenant-authorized Django contract with Sarvesh; do not treat frontend demo formulas as approval of production definitions.

The existing normalized dashboard adapter is reusable only after an explicit HTTP request/response binding is agreed. Its sample workspace/company identifiers must not be assumed to represent Django organizations. No backend endpoint, organization hierarchy or analytical response envelope was fabricated.

## KPI definitions

### Sprint 2 Phase 4 workflow overview

`src/features/dashboard/live/workflowOverview.ts` computes provisional **browser-demo** workflow summaries, never production revenue, profit or receivables. The separate `/dashboard` sample and its existing analytics adapter remain unchanged. No combined total mixes Django CRM counts, local financial records or Streamlit sample figures.

| Demo metric | Current calculation |
| --- | --- |
| Bookings / booked amount | Count and sum of local booking records, in integer INR paise |
| Submitted payments | Current pending + verified + rejected receipt counts; unsubmitted receipts excluded |
| Pending / verified / rejected | Current receipt status counts, with amounts summed separately |
| Verified amount | Sum of receipts with a final local verified decision |
| Outstanding amount | Booked value minus verified amount; includes pending, unsubmitted and uncovered value |
| No active receipt / Sales remaining balance | Booked value minus recorded, pending and verified receipts; rejected receipts excluded |
| Coverage chart | Verified + pending + unsubmitted + no active receipt equals booked value |
| Recent activity | Latest eight saved audit events, newest timestamp first; append order breaks timestamp ties |

Rejected receipts remain in history and do not reduce outstanding. A distinct replacement can restore coverage, so historical receipt amounts can exceed booked value. A fully verified booking takes priority over its historical rejection in the derived booking status. Activity describes the historical event and labels each linked receipt's **current** status separately.

Nihar: confirm these definitions, counts versus unique bookings, treatment of partial receipts, rejected/replaced/corrected payments, reversals, overpayments/refunds, taxes/fees, revenue-recognition timing and whether outstanding should mean unverified or uncollected value. Confirm production periods and date basis (booking/payment/submission/decision), currency/precision, zero versus missing values, rounding, freshness and reconciliation with the server ledger. Provide expected examples for partial, rejected, replaced, fully verified, empty and multi-organization cases. The current overview covers all local saved records, with no invented period, trend, profit or growth output.

Confirm what sales and profit represent (including gross/net treatment, costs, service charges, returns and adjustments), transaction-count definitions, business-vertical grouping and the reporting-period scope.

The demo uses the five illustrative Streamlit rows. It sums sales/profit/counts and calculates overall margin as total profit divided by total sales. Reported row margins remain source percentages. Confirm whether these formulas and definitions are appropriate for production; do not infer approval from their existence in the prototype.

## Missing values, precision and comparisons

Confirm null versus zero semantics, incomplete-coverage rules, zero/negative denominators, rounding and currency precision. Demo monetary sums use paise; this must not become a blanket assumption for future currencies. The frontend model displays numbers in major currency units and margins in percentage points, with unavailable metrics represented as `null`.

Confirm comparable-period rules, period identifiers/labels and any supported comparison outputs. The demo has no confirmed accounting period and therefore says `Sample snapshot`. No growth rates, historical series or projections should be invented to fill missing results.

## Analytical outputs and provenance

Confirm the structure and meaning of authoritative KPI totals, vertical breakdowns, observation identifiers/text, coverage, validation status and source references. Define whether insights are rules, statistical outputs or AI-generated advice, and how those methods should be described in the UI.

The existing dashboard labels its observations as rule-based. If a new analytical method is introduced, its presentation metadata and copy need to be agreed rather than reusing that label automatically.

For reconciliation, confirm period alignment, expected coverage and tolerances separately from the prototype's screening rules. Forecasting requires an agreed method and adequate comparable history; no production forecasting capability is assumed.

## Frontend integration boundary

`model.ts` retains demo totals/observations and presentation sorting. `mockDashboardService` uses the demo calculations; the live adapter does not call them. It maps and validates the supplied response, then preserves backend analytical values as returned. Runtime validation checks shape, finite/null values and request correlation; it deliberately does not certify the business formulas or recompute results.

Provide approved input/output examples for complete, partial, empty, zero-sales and negative-adjustment cases so regression tests can reflect the production contract.
