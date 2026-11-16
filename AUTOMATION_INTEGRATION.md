# Automation Integration

> Baseline sync, 16 November 2026: this automation branch now includes Pranav's
> integration/frontend-backend baseline at ec8e8b9, with its frontend, backend
> and app.py preserved exactly. Existing automation modules were reused.
> [docs/AUTOMATION_HANDOFF.md](docs/AUTOMATION_HANDOFF.md) is the current handoff;
> the sections below retain earlier prototype planning and are historical where
> they conflict with that handoff or the backend's current models/services.
> The earlier HTTP 400 checkpoint is not the current Make connection status.
> A confirmed send exists; full tenant-scoped Django campaign integration is
> still separate work. Do not implement proposed backend/outbox/notification
> APIs from a roadmap without agreement with their owners, and do not wire
> operational automation to browser demo/localStorage records.

For the concrete Make + LLM + Gmail configuration recipe, actual JSON contract,
timeout/deduplication limitations, and approval-gated test stages, see
[MAKE_CAMPAIGN_DEMO.md](MAKE_CAMPAIGN_DEMO.md). No external test has been executed.

## Current Scope

This branch contains the outbound campaign request/acknowledgment contract, reusable LLM prompt contexts, an automation-owned execution ledger, a stateless trigger/action dispatcher, and a pure payment-reminder planner. It does not create invoice/payment tables or copy records from the CRM backend.

The campaign unit tests use mocked Make responses. A live end-to-end LLM/email demonstration still requires access to the Make scenario and an approved test recipient. No real customer campaign should be used as a test.

## Outbound Make.com Scenario

The CRM posts one customer per request. Existing top-level fields remain available to preserve current Make mappings:

`name`, `email`, `preferred_destination`, `last_booking_date`, `loyalty_tier`, and `interests`.

The `automation` object contains:

- `event`: `outbound_campaign.requested`
- `template_key`: a key from `engine.email_templates.EMAIL_TEMPLATES`
- `idempotency_key`: stable for the local customer row
- `llm_context`: system instructions, template instructions, structured customer context, and the required `{subject, body}` output shape

Suggested Make flow:

1. Receive the webhook and check the idempotency key. Do not send twice for the same key; use the scenario's existing idempotency facility or an idempotent downstream endpoint.
2. Pass the supplied system instructions, template instructions, and customer context to the approved LLM module. Require JSON with non-empty `subject` and `body`; reject content that invents bookings, benefits, prices, discounts, or availability.
3. Send the generated email using the existing approved email module.
4. Only after that module succeeds, return HTTP 200 with JSON such as:

```json
{
  "status": "sent",
  "idempotency_key": "outbound-customer-123",
  "delivery_id": "provider-or-make-delivery-id"
}
```

The CRM marks a customer `Sent` only when the response is HTTP 200, `status` is `sent` or `delivered`, the echoed idempotency key matches exactly, and `delivery_id` is a non-empty provider/send identifier. An HTTP 200 alone is not confirmation. `queued`, `processing`, and `accepted`/`provider_accepted` are recorded as non-final states: the customer remains `Pending` and the CRM will not automatically resend that operation. Before live use, configure an authenticated final callback or an operator reconciliation process that checks the Make/provider record by operation key; never manually mark such a customer sent merely to clear the queue. Return a failure status/body for scenario errors.

The sender retries transient request errors, HTTP 429, and HTTP 5xx up to three attempts with the same idempotency key; Make must deduplicate retries to avoid duplicate emails. The local SQLite ledger records only operation metadata: key, template key, lifecycle state, attempt count, timestamp, delivery identifier, and short error category. It never stores the email payload, webhook URL, credentials, headers, or raw response body. A confirmed ledger record can safely reconcile a customer left `Pending` by an interrupted local database update without re-posting the email.

The current local customer schema contains preferred destination, last booking date, loyalty tier, and interests, but not a full booking history or detailed tier benefits. The LLM must not infer missing data. Expanding personalization requires an approved backend customer-data contract.

Execution details are logged through Python logging and the local automation ledger. The ledger is scoped to outbound automation only; it is not a Sales, Accounts, Invoice, or Payment database.

## Secure configuration

The sender now requires `MAKE_OUTBOUND_WEBHOOK_API_KEY` from the process environment
or the UI's ignored Streamlit secrets configuration. It sends this value only in
`x-make-apikey`, requires HTTPS, rejects CR/LF in the key, and disables redirects.
Missing authentication fails before HTTP or ledger creation. Do not put a real
value in `.env.example`; `.env` is not automatically loaded by this implementation.
The controlled test runner instead obtains the same secret from
`MAKE_TEST_WEBHOOK_API_KEY` and passes it explicitly to the sender. Normal campaign
retry behavior is unchanged; the controlled runner limits the test to one attempt.
Webhook key reference `281033` is attached to existing webhook `4056724`; the URL
is unchanged. Scenario `8426296` remains inactive. Configuration verification is
not an authenticated network test and proves no email was sent.

`MAKE_OUTBOUND_WEBHOOK_URL` is read only from the process environment or an untracked Streamlit secrets file. `.env.example` intentionally contains only the variable name and no value. Do not add a live URL, API key, token, or secret to source, tests, documentation, screenshots, or commits.

Prior exports and the obsolete downloaded copy contained exposed credentials/webhook URLs. Treat them as compromised and rotate or revoke them manually before any live use. The permanent automation branch intentionally does not include the downloaded `portal.py`.

## Make.com / LLM configuration and safe test procedure

Manual Make configuration is still required. Configure the scenario in this order:

1. **Custom webhook** — receive the CRM payload and immediately validate that `automation.idempotency_key` is present.
2. **Data Store or equivalent idempotency check** — key entries by that idempotency key. Do not send a second email for an existing final operation.
3. **LLM step** — use an approved Make connection/HTTP credential, not a value in Python. Supply `automation.llm_context`; require JSON with non-empty string `subject` and `body`. If the LLM fails, times out, or returns invalid content, route to the supplied safe template instead.
4. **Email provider step** — map the recipient from `email`, subject/body from the validated LLM result or fallback, and capture the provider's message ID. A provider-accepted result is not a delivery confirmation.
5. **Webhook response** — only after the email step succeeds, return HTTP 200 with `status: "sent"`, the unchanged idempotency key, and the non-empty provider message ID as `delivery_id`. Return a non-final/failure response for every other outcome. Use `delivered` only if the provider later supplies actual delivery confirmation.

Use a disposable test inbox and one synthetic customer row. Confirm the LLM fallback route, duplicate-key route, email-provider failure route, and final response contract. Do not run the scenario against a real customer list or live payment data without explicit approval.

## Payment Reminder Planner

`engine.payment_reminders.plan_payment_reminders` is stateless. The backend caller supplies invoice ID, payment status, timezone-aware due/current timestamps, reminder counts, and the last customer/account notification timestamps. It returns template keys and idempotency keys; it never stores invoice or contact history.

Default policy: upcoming notice within three days of due date, overdue notice after a one-day grace period, customer reminder cooldown of seven days, maximum three customer reminders, and Accounts escalation three days after the due date with a seven-day escalation cooldown. All values are configurable through `ReminderPolicy`.

Paid, settled, unverified, and pending-verification payments do not produce customer reminders. Pending/unverified payments should instead trigger an internal Accounts workflow from the backend event. The backend must persist notification counts/timestamps and enforce the returned idempotency keys; without that source state, repeat suppression cannot be guaranteed across process restarts.

## Trigger/Action Framework

`engine.workflow_automation.WorkflowEngine` matches backend-supplied event types and simple payload filters to registered action handlers. It is intentionally in-memory and stateless: it has no queue, scheduler, CRM storage, authentication, durable execution log, retry policy, or cross-process deduplication. The source system must provide stable event IDs; handlers must use backend/API idempotency. This is an integration point, not yet a user-configurable workflow product.

`engine.sales_to_accounts_workflows` adds local, mocked mappings for the latest draft event names: `payment.submitted`, `payment.verified`, `payment.approved`, and `payment.rejected`. It returns in-memory notification or invoice-preparation intents only. It never verifies/approves a payment, sends a notification, or creates an invoice. The approved-payment mapping requests invoice preparation; it does not create an invoice. Repeated mock events deliberately produce the same deterministic intent key; durable `event_id` deduplication remains a backend/event-receiver requirement before live handlers are connected.

## Backend Dependencies to Confirm with Sarvesh

No invoice/payment API or event implementation is present in the current GitHub branch: the database models, database access module, sales engine, and lead engine are empty. Before connecting automation, confirm the canonical backend interfaces below with Sarvesh:

- Booking/deal IDs, canonical customer IDs, and the authoritative booking/payment records.
- A signed or authenticated `payment_submitted` event/API with stable event ID, booking ID, amount, currency, payment mode (`Cash`, `UPI`, `Online`), transaction reference requirements, salesperson ID, and timestamp.
- Accounts notification API/channel, recipients, and delivery result contract.
- Payment verification and invoice approval endpoints, allowed state transitions, and the event emitted after approval.
- Invoice due-date/status API, partial-payment behavior, and the supported statuses for reminders.
- Durable idempotency and notification-history fields/API for customer reminders and Accounts escalations.
- Sandbox credentials/test data, authorization scopes, retry limits, and error response formats.

After those contracts are confirmed, connect handlers to the existing backend APIs, not a new local database. Until then, sales-to-Accounts routing, invoice creation, live reminders, and production escalation are not wired and must not be presented as complete.

## Validation

Run the local tests from the repository root:

```powershell
python -m unittest discover -s tests -v
```

The tests prove request payloads, bounded retry behavior, durable operation claims, idempotency-key stability, acknowledgment gating, reminder scheduling/cooldowns, and mocked event/action matching. They do not prove the external Make scenario or backend APIs are configured.

## Sprint 2 Local Demonstration Architecture

Sprint 2 adds three automation-owned, local components. They keep business data and state transitions in the Sales-to-Accounts backend:

| Component | Local/demo capability | Production dependency |
| --- | --- | --- |
| `engine.llm_campaigns` | Deterministic mock generation using reusable templates and synthetic customer interest, booking-date, and loyalty-tier context; safe fallback on provider failure. | Approved LLM/Make connection and the backend-approved customer-data contract. |
| `engine.receivables_automation` | Converts supplied synthetic receivable snapshots into upcoming/overdue reminder, verification, pending-invoice, and Accounts-escalation intents. | Authoritative invoice/payment status, reminder history, and an approved notification channel. |
| `engine.trigger_action_framework` | Durable, automation-owned execution metadata for event and schedule rules, conditions, idempotency, cooldowns, dry runs, logs, retry timing, and a 15-minute processing lease. | Authenticated backend event receiver/queue and idempotent Accounts/Sales/invoice-intent endpoints. |

The local SQLite files contain execution metadata only and must remain ignored (`*.db`). They are not a payment, invoice, customer, or receivables database. A processing lease suppresses a concurrent duplicate action. An operation abandoned after its lease expires may be retried with the same deterministic idempotency key; the eventual external action endpoint must honor that key.

### LLM configuration and fallback

`LLMConfiguration` makes the provider and model explicit. The checked-in demo configuration is `provider="mock"` and `model="local-demo-v1"`; it has no network client and reads no credential. A future live adapter is injected into `generate_campaign_email`, and must obtain credentials exclusively from an approved Make connection or environment/secrets store.

The generator uses reusable keys from `engine.email_templates`: currently `travel_reengagement_v1` and `loyalty_appreciation_v1`. It personalizes only supplied fields: name, preferred destination, interests, loyalty tier, and last booking date. If the provider errors or returns an empty/invalid subject or body, it returns the conservative fallback template and sets `used_fallback=true`. It does not invent bookings, availability, pricing, discounts, or tier benefits.

### Reminder configuration and intent types

`ReminderPolicy` remains the single timing policy: upcoming window three days, overdue grace one day, customer cooldown seven days, maximum three customer notices, escalation after three overdue days, and Accounts escalation cooldown seven days. The caller may configure all values. The adapter produces only intents:

| Supplied state | Intent | Recipient | No automatic side effect |
| --- | --- | --- | --- |
| Unpaid and in upcoming window | `customer_payment_reminder` | Customer | No email is sent. |
| Overdue | `customer_payment_reminder` and, when policy permits, `accounts_payment_escalation` | Customer / Accounts | No payment mutation or escalation delivery occurs. |
| `pending_accounts_verification` | `pending_accounts_verification` | Accounts | No verification is performed. |
| `pending_invoice` | `pending_invoice_notification` | Accounts | No invoice is created or issued. |

Cooldown/deduplication is based on the backend-supplied persisted counts/timestamps and deterministic intent keys. The mock adapter deliberately holds no parallel payment database.

### Trigger/action examples and expected event payload

`TriggerActionRuntime` supports both `event` and `schedule` triggers. Each rule has simple equality conditions, a target action, cooldown scope, retry policy, a deterministic idempotency key, execution logs, and dry-run mode. Dry run records an intent preview without calling an action.

| Trigger | Condition | Intent/action | Required minimum payload |
| --- | --- | --- | --- |
| `payment.submitted` | payment submitted | Accounts notification intent | `event_id`, `payment_id`, `deal_id`/`booking_id`, timestamp |
| `payment.rejected` | payment rejected | Sales notification intent | `event_id`, `payment_id`, rejection reason, timestamp |
| `payment.approved` | payment approved | Invoice-preparation intent | `event_id`, `payment_id`, `deal_id`/`booking_id`, timestamp |
| scheduled `daily-receivables` | invoice status `overdue` | Customer reminder / Accounts escalation intent | stable run/event ID, `invoice_id`, status, due timestamp |

For live use, every event also needs an authenticated/signed source, immutable canonical IDs, event occurrence timestamp, schema version, retry semantics, and an event ID stable across redelivery. The backend, not this branch, must authorize any notification and retain notification history. The existing mocked `payment.verified` mapping is retained but is not a substitute for Sarvesh's verification flow.

## 14 November Safe Demonstration Runbook

1. Use the permanent `automation/outbound-campaign` branch and leave all secrets unset. From the repository root, run `python -m unittest discover -s tests -v`.
2. Run `python demo_sprint2.py`. It uses only `demo@example.test`, synthetic invoice/payment IDs, a temporary local SQLite file, and the mock LLM. It makes no HTTP request and sends no email.
3. Show the JSON output: `mode` must be `local_mock_only`; the campaign includes personalization; receivables include reminder/verification intents; payment events resolve to Accounts, Sales, and invoice-preparation intents; the scheduled item is explicitly a dry-run preview.
4. To demonstrate fallback, run the relevant unit test (`tests.test_llm_campaigns`) or inject a failing provider in a controlled local session. Confirm `used_fallback` is true. Do not route it to an email module.
5. Only if separate written approval, a configured Make scenario, and a disposable inbox are available, follow the earlier Make manual procedure. Capture the provider message ID and return exactly the final acknowledgement contract. Do not call `sent` or `delivered` from webhook acceptance alone.

Live demo remains blocked on Sarvesh's APIs/events, approved Make and LLM connections, a disposable recipient approval, and the authenticated final callback/reconciliation path for non-final outbound statuses. No live request was performed while preparing this branch.
