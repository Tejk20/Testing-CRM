# Sprint 2 — Sales to Accounts demo, Phase 3

The original workflow below is preserved. The later integration Phase 2 adds invoice preparation and receivables: [current Accounts guide](integration-phase-2-accounts-testing.md). The historical validation at the end is not a new Django/browser test result for that phase.

## Scope and routes

- /live/sales retains the live Django prospect/customer summaries and adds functional local demo booking/payment forms.
- /live/sales/leads and /live/crm keep their existing real CRUD services unchanged.
- /live/finance uses the existing Finance role guard and payment read permission. It offers pending/verified/rejected/all-submitted views, payment/booking details, search and method filters, review KPIs, decision metadata and audit history. Authorized independent reviewers can approve/reject submissions.
- Existing /sales, /finance, /dashboard and all other demo routes are unchanged.
- AppShell, navigation, authentication, design tokens and the API transport are reused.

## One shared local store

DemoWorkflowProvider wraps the protected live shell. The typed store is shared by Sales and Accounts views and keeps the existing key analytical-crm:demo-sales:v1:<encoded organization ID>. The envelope is now version 3, adding invoices to the version 2 decisions/audit records. Existing version 1/2 records are read without writing over them; the next successful command saves version 3. Legacy history uses the original timestamps and actor IDs, with missing names/roles explicitly marked unknown. A new organization starts empty; no transactional samples are seeded.

Data survives refresh and re-login for the same organization on the same browser origin. Authentication remains memory-only: refresh requires signing in again, after which demo data reloads. This is not cross-device or server persistence. No credentials/tokens are stored. Bookings may hold a real customer UUID and name snapshot locally, or an explicitly free-text demo label. A local UUID reference is not a Django booking foreign key or a customer mutation.

Commands read the latest storage state, re-check the active identity/organization/permissions, validate, persist and then publish a new snapshot. Same-tab commands serialize; supported browsers also use Web Locks across tabs. Storage events reload other tabs. Without Web Locks the fallback only serializes within one store; backend transaction/idempotency guarantees remain a production dependency.

Blocked/full storage reports an error without displaying a successful save. Invalid/incompatible saved data is not silently overwritten. The schema validates IDs, dates, amounts, payment links, references, submission/decision metadata, event consistency and balances. LocalStorage is editable browser state, not a security boundary, tamper-proof audit or financial ledger; use fictional data. No UI command edits or removes audit events.

## Booking and payment behavior

Booking: customer, title/service, positive INR amount, valid date and optional notes. Payment: linked local booking, amount, Cash/UPI/Online method, payment date, digital transaction reference when relevant, and notes. Booking dates may be in the future; payment dates may not. All amounts use integer paise, up to INR 999,999,999.99 per record, with no more than two decimal places.

Partial receipts are allowed. Recorded, pending and verified receipts count toward the booking balance; rejected receipts remain in history but release their amount for a distinct replacement. Overpayments are rejected. Digital references remain unique across all receipts, including rejected ones, ignoring case/whitespace. Identical cash receipts are blocked; distinct receipts can use different notes. These are provisional demo rules requiring backend agreement.

Forms disable repeat submission and use stable per-form request IDs. Repeating a saved request ID returns the existing record; reusing it with different input is rejected. Store checks apply even if callers bypass the form validation.

Booking statuses are derived: Awaiting payment, Payment recorded, Pending Accounts, Partially verified, Verified and Payment rejected. Pending/new receipts take priority; fully verified coverage takes priority over historical rejection. Submit to Accounts moves only currently unsubmitted receipts to pending, with actor and timestamp. Repeating it cannot duplicate queue rows. Later partial payments can be recorded and submitted independently.

Only pending receipts can receive a decision. Rejection requires a trimmed non-blank reason (up to 2,000 characters); approval permits an optional note. Decisions store reviewer ID, name, role and timestamp, and append a transition event. Decisions are final in this phase: no edit, reversal, repeat decision or resubmission of a rejected receipt. Sales shows each decision/reason, updated balances and booking audit history. It retains its read-only pending queue.

Accounts KPIs count submitted receipts by status and total demo-verified paise. Filters do not alter all-record KPIs, and unsubmitted receipts never appear in review views. One clear demo notice per workspace explains local persistence and the absence of real funds/API processing. Phase 4 adds a read-only CEO browser-workflow overview from this same store; production CEO analytics remain unconnected. See sprint-2-ceo.md.

## Provisional client-side permissions

Existing route guards stay intact. Reading the transactional Sales demo additionally requires deals:read. Creating a booking requires deals:create; recording/submitting demo payments requires deals:update. Accounts reading requires the existing Finance module guard plus payments:read; deciding also requires approvals:approve (the current Django Accounts policy includes it). Sales-role users cannot verify, even with extra permissions. The receipt recorder and submitter cannot review that receipt, including after a role change to CEO. Other authorized reviewers, including CEO wildcard users, can decide independent submissions. Accounts cannot invoke Sales commands without independently granted Sales access.

All store mutations verify the currently active organization and permissions again after any lock wait. These frontend checks do not authorize actual banking operations; real API enforcement must be implemented by the backend team.

## Remaining backend dependencies

- Booking/deal model, approved status transitions, customer relationships, currency/decimal formats and tenant/ownership rules.
- Payment receipt creation, Cash/UPI/Online evidence/references, duplicate/idempotency rules, balances and partial-payment policy.
- Server-enforced Accounts submission, independent-review permissions, atomic decisions, reversal/corrections and durable audit history. Client-side demo approvals do not verify funds.
- Final Sales/Accounts permissions, license entitlements, concurrency controls and cross-device access.
- Approved analytical definitions and CEO visibility of verified payments.
- Payment-gateway collection if requested later; current Online/UPI methods only record fictional receipts.

No URLs or response formats for these missing APIs are invented. No automatic migration or upload of local demo records is implemented.

## Verification

npm run build, npm run lint and npm test. Tests cover the Phase 2 workflow plus approve/reject permissions, own-review denial, mandatory reasons, terminal transitions, duplicate/stale decisions, decision persistence, audit consistency, version 1 migration, rejection/replacement balances, review filtering/KPIs, clock reversal, cancellation and failed writes.

For repeatable peer-review browser QA, run npm run test:django -- --serve --accounts-qa. This opt-in harness creates random synthetic Sales/Accounts users in one temporary in-memory Django organization, prints their disposable credentials and keeps the backend running after the HTTP contract checks. It does not edit backend files or an existing database. Point a separate Vite process at the printed origin using VITE_API_BASE_URL. Stopping the harness discards the users/database. These fixtures are never part of the application or normal login behavior.

Phase 3 validation: production build and lint pass; all 77 frontend tests pass (12 new decision/review tests). The real Django HTTP contract harness passed auth, refresh, customer/prospect CRUD and tenant isolation checks. Browser QA with separate Sales/Accounts users created and submitted Cash/UPI/Online receipts, blocked an empty rejection reason, saved a rejection and approval, exercised status/method/search filters and an empty result, cancelled a draft decision, and restored the saved decisions after refresh and sign-in. Sales showed both decisions, reviewer metadata, reasons and the updated balance. At 390px, document/main widths had no horizontal overflow. Existing /sales, /finance and /dashboard demo screens remained available; the browser console reported no errors.

## Phase 3 changed files

All paths below are relative to frontend/. No backend/auth service/real CRM API modules were changed.

| Area | Files |
| --- | --- |
| Accounts workspace | src/features/finance/AccountsQueuePage.tsx; src/features/finance/AccountsVerificationWorkspace.tsx (new); src/features/finance/VerificationForm.tsx (new) |
| Shared workflow model/store | src/features/sales/workflow/types.ts; src/features/sales/workflow/model.ts; src/features/sales/workflow/store.ts; src/features/sales/workflow/schema.ts (new); src/features/sales/workflow/audit.ts (new); src/features/sales/workflow/reviews.ts (new) |
| Shared workflow UI | src/features/sales/workflow/AuditHistory.tsx (new); src/features/sales/workflow/PaymentStatusBadge.tsx (new); src/features/sales/workflow/DemoWorkflowNotice.tsx; src/features/sales/workflow/PendingAccountsQueue.tsx; src/components/ui/Badge.tsx |
| Sales integration | src/features/sales/workspace/SalesWorkflow.tsx; src/features/sales/workspace/SalesWorkspacePage.tsx |
| Validation | tests/demo-sales-workflow.test.mjs; scripts/verify-django.mjs |
| Documentation | README.md; docs/django-integration.md; docs/sprint-2-sales.md |
