# Production readiness checklist

15 November 2026. Overall: **BLOCKED for real Sales → Accounts → CEO financial operation**. Frontend: **PARTIALLY READY for manual acceptance of the explicitly labelled demo**. A successful build does not establish production security or live end-to-end correctness.

## Assessment

| Area | Readiness | Evidence / required acceptance |
| --- | --- | --- |
| Authentication | PARTIALLY READY | Existing JWT login, membership-bound `/me`, GET-only refresh, identity rechecks and local signout; fixture-tested. Real expiry/login/network tests remain manual. Refresh requires sign-in again; no persistent session or server logout/revocation. |
| Permission-aware UI | PARTIALLY READY | Central module access, role homes, restricted routes and independent demo review; 5-role navigation tests. No Sales/Accounts Dashboard link. Permission changes refresh from server. Backend enforcement must be integration-tested with actual tenant accounts. |
| Tenant isolation | PARTIALLY READY | Tenant-scoped ORM/auth/relationship contracts inspected; local stores fail closed for mismatched org/session. Neither frontend checks nor localStorage provide a secure data boundary. Deployed cross-tenant API tests pending. |
| CRM record reliability | PARTIALLY READY | ID-bound responses, explicit-change PATCH, pending/uncertain create guards and recovery reloads now tested. Missing server idempotency, uniqueness/conflict policy and same-field concurrency protection. |
| Sales lifecycle | PARTIALLY READY | Dedicated routes, conversion recovery, exact references and append-only interactions. Calls/bookings are local; true scheduled-task completion/assignment and atomic conversion are absent. |
| Accounts/financial correctness | BLOCKED | Browser-only receipts/invoices/receivables; no financial REST API or authoritative balance. Backend verification/approval differs from demo. Internal rejection maker-checker gap remains. |
| CEO/API/analytics | BLOCKED for financial reporting | Existing customer/lead adapters and separate demo financial projections. No authorized analytics/financial aggregation API, revenue-recognition/profit model or reliable production projections. CEO UI and calculations unchanged in this pass. |
| Failure recovery | PARTIALLY READY | Controlled timeout/network/abort/decode/storage errors, retryable reads, no mutation auto-replay, route boundary and secure-ID fallback. Fixture-tested; real network and browser failures still need manual acceptance. |
| Persistence | BLOCKED as an enterprise ledger | Local stores retain legacy data and reject corruption without overwrite. Same-browser/org only, quota/tampering risks, no durable cross-device workflow or audit. No destructive storage changes made. |
| Accessibility/responsiveness | PARTIALLY READY | Existing associated labels/errors, busy/disabled states, focus treatments, scrollable tables, mobile navigation and route boundaries; markup regressions pass. Keyboard, screen-reader, 390px/mobile and actual browser acceptance were not executed. |
| Performance | PARTIALLY READY | Follow-up aggregation now O(N), verified by access-count regression. Existing paginated CRM and lazy Sales pages preserved. No browser profiling, load tests, production network budget or new dependencies. |
| Frontend static validation | READY for this source snapshot | 231/231 Node tests, configured Oxlint, standalone TypeScript and production build pass. Does not imply the other rows are ready. |
| Deployment/operations | BLOCKED pending validation | Real runtime, schema/migration compatibility, production settings, server concurrency/audit behavior, backups, monitoring and delivery checks are outside this frontend pass. |

Relevant code: `src/features/auth/live/{SessionProvider.tsx,session.ts,moduleAccess.ts,navigation.ts}`, `src/lib/api/client.ts`, `src/components/RouteErrorBoundary.tsx`, `src/components/ScreenErrorBoundary.tsx`, `src/features/records/{service.ts,mutation.ts,fields.ts}`, `src/features/sales/{prospects/journey.ts,prospects/services.ts,workflow/store.ts}`, and `src/app/router.tsx`. Backend evidence: `backend/apps/accounts/authentication.py`, `backend/apps/core/viewsets.py`, `backend/apps/finance/services.py`, `backend/apps/finance/urls.py`.

## Verified checks

| Command | Actual result |
| --- | --- |
| `npm test` | PASS — 231 passed, 0 failed, 0 skipped. Existing tests retained; 15 integrity tests added. |
| `npm run lint` | PASS — repository script runs Oxlint. No ESLint configuration was added and no ESLint result is claimed. |
| `.\node_modules\.bin\tsc.cmd -b --pretty false` | PASS — standalone TypeScript project validation. |
| `npm run build` | PASS — TypeScript plus Vite production build. |

Build output: main JS **397.42 kB / 112.69 kB gzip**, workflow-store chunk **100.35 kB / 33.71 kB gzip**, CSS **29.64 kB / 6.54 kB gzip**, plus lazy Sales chunks and fonts. These are generated artifact sizes, not measured page performance. No speculative bundler/library changes were made.

Tests cover service responses, form-validation functions, mocked session/permissions, local storage/state transitions, selector calculations and server-rendered markup. The new simulated-contract workflow includes four calls, customer creation/link, Cash/UPI/Online submission, independent review, Sales update, CEO summary and issued receivable. It does not test browser effects, real network, Django persistence or concurrent employees.

The existing Django harness invokes migrations and was not run. Backend/analytics/automation tests were not executed, databases were not opened by application code and no notifications were sent. See [end-to-end-workflow-audit.md](end-to-end-workflow-audit.md) for backend test gaps.

## Release gates / next five actions

1. **Pranav + tester:** complete [manual-regression-testing.md](manual-regression-testing.md) with existing disposable tenant accounts; record actual browser/network results, mobile/keyboard checks and any failures. Preserve the CEO dashboard.
2. **Sarvesh:** fix financial self-rejection and confirm atomic CRM mutation+audit; add backend regression tests, idempotency/concurrency and tenant coverage. Validate finance migration dependencies independently before exposing APIs.
3. **Sarvesh + Pranav:** agree and expose Deal/payment/submission/verify/approve/reject contracts, then replace demo adapters incrementally. Preserve distinct live/demo records and do not silently upload local history. Include contract and real integration tests.
4. **Sarvesh + Pranav:** deliver interaction/follow-up completion, directory/assignment and transactional conversion; then invoice/receivable/customer-history APIs with agreed state/eligibility rules.
5. **Nihar + Sarvesh + Pranav:** define authoritative KPI/date/currency/coverage contracts and publish reporting endpoints; validate operational records before advanced analytics or automation. Do not equate bookings/collections/revenue.

Manual acceptance remains pending. No staging, commit, push or database operation is authorized by this checklist.
