# Sprint 2 — Sales to Accounts demo, Phase 2

## Scope and routes

- /live/sales retains the live Django lead/customer summaries and adds functional local demo booking/payment forms.
- /live/sales/leads and /live/crm keep their existing real CRUD services unchanged.
- /live/finance uses the existing Finance role guard and shows the shared pending Accounts queue. Payment read permission is also required. Verification/rejection is not implemented.
- Existing /sales, /finance, /dashboard and all other demo routes are unchanged.
- AppShell, navigation, authentication, design tokens and the API transport are reused.

## One shared local store

DemoWorkflowProvider wraps the protected live shell. The typed store is shared by Sales and Accounts views and persists under analytical-crm:demo-sales:v1:<encoded organization ID>. Its versioned envelope repeats the organization ID and validates all saved bookings/payment relationships before use. A new organization starts empty; Phase 1 fictional confirmed/queued examples are not seeded as transactional records.

Data survives refresh and re-login for the same organization on the same browser origin. Authentication remains memory-only: refresh may require signing in again, after which demo data reloads. This is not cross-device or server persistence. No credentials/tokens are stored. Customer names are free-text demo labels, not mutations or foreign-key links to Django customers.

Commands read the latest storage state, re-check the active identity/organization/permissions, validate, persist and then publish a new snapshot. Same-tab commands serialize; supported browsers also use Web Locks across tabs. Storage events reload other tabs. Without Web Locks the fallback only serializes within one store; backend transaction/idempotency guarantees remain a production dependency.

Blocked/full storage reports an error without displaying a successful save. Invalid/incompatible saved data is not silently overwritten. The schema validates IDs, dates, amounts, payment links, references, submission metadata and balances. LocalStorage is editable browser state, not a security boundary or financial ledger; use fictional data.

## Booking and payment behavior

Booking: customer, title/service, positive INR amount, valid date and optional notes. Payment: linked local booking, amount, Cash/UPI/Online method, payment date, digital transaction reference when relevant, and notes. Booking dates may be in the future; payment dates may not. All amounts use integer paise, up to INR 999,999,999.99 per record, with no more than two decimal places.

Partial receipts are allowed. All recorded receipts, including submitted ones, count toward the booking balance; overpayments are rejected. Digital references are required and unique across the organization's demo receipts, ignoring case/whitespace. Identical cash receipts are blocked; distinct receipts can use different notes. These are provisional demo rules requiring backend agreement.

Forms disable repeat submission and use stable per-form request IDs. Repeating a saved request ID returns the existing record; reusing it with different input is rejected. Store checks apply even if callers bypass the form validation.

Booking statuses are derived: Awaiting payment, Payment recorded, Pending Accounts. No payment is marked paid/verified/confirmed. Submit to Accounts moves only currently unsubmitted receipts to pending, with actor and timestamp. Repeating it cannot duplicate queue rows. Later partial payments can be recorded and submitted independently. Previously submitted payments remain unchanged.

Search/status filters apply to the booking list; KPI totals cover all local records. The pending queue is read-only in both workspaces. One demo notice per workflow view replaces repeated sample warnings.

## Provisional client-side permissions

Existing route guards stay intact. Reading the transactional Sales demo additionally requires deals:read. Creating a booking requires deals:create; recording/submitting demo payments requires deals:update. CEO wildcard permissions work as before. Lead-only/read-only users cannot perform these actions. Accounts requires the existing Finance module guard plus payments:read and cannot invoke Sales commands unless independently granted Sales read/write access.

All store mutations verify the currently active organization and permissions again after any lock wait. These frontend checks do not authorize actual banking operations; real API enforcement must be implemented by the backend team.

## Remaining backend dependencies

- Booking/deal model, approved status transitions, customer relationships, currency/decimal formats and tenant/ownership rules.
- Payment receipt creation, Cash/UPI/Online evidence/references, duplicate/idempotency rules, balances and partial-payment policy.
- Durable Accounts submission, verification/rejection, reversal/corrections and audit history.
- Final Sales/Accounts permissions, license entitlements, concurrency controls and cross-device access.
- Approved analytical definitions and CEO visibility of verified payments.
- Payment-gateway collection if requested later; current Online/UPI methods only record fictional receipts.

No URLs or response formats for these missing APIs are invented. No automatic migration or upload of local demo records is implemented.

## Verification

npm run build, npm run lint and npm test. Tests cover amount/date validation, all payment methods, persistence/reload, organization isolation, request idempotency, digital/cash duplicates, concurrent balance checks, partial submissions, duplicate queue prevention, read-only/Accounts/session changes, storage errors/corruption and cancellation.

Browser verification used the existing isolated in-memory Django harness. A booking and Cash/UPI/Online receipts were created; negative/overpayment amounts, missing digital references and duplicate references were blocked. Partial submission followed by two additional receipts produced three queue rows without duplicating the first. The same records survived page reload, sign-in and navigation to Finance. A second organization started with no bookings or payments. Mobile checks at 390px showed no page/main horizontal overflow. Existing demo Sales/CEO routes remained available. No actual funds were collected or verified.
