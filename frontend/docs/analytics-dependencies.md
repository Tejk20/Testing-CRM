# Analytics dependencies — Nihar

Status: **pending confirmation**. Current demo calculations are reference behavior, not approved production analytics definitions.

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
