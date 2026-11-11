# Automation Integration

## Current Scope

This branch contains the outbound campaign request/acknowledgment contract, reusable LLM prompt contexts, a stateless trigger/action dispatcher, and a pure payment-reminder planner. It does not create invoice/payment tables or copy records from the CRM backend.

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

The CRM marks a customer `Sent` only when the response is HTTP 200, `status` is `sent` or `delivered`, and the echoed idempotency key matches. An HTTP 200 alone is not confirmation. Return a failure status/body for scenario errors. The sender retries transient request errors, HTTP 429, and HTTP 5xx up to three attempts with the same idempotency key; Make must deduplicate retries to avoid duplicate emails.

The current local customer schema contains preferred destination, last booking date, loyalty tier, and interests, but not a full booking history or detailed tier benefits. The LLM must not infer missing data. Expanding personalization requires an approved backend customer-data contract.

Execution details are logged through Python logging and returned in the campaign result. They are not yet persisted as a durable workflow audit log.

## Payment Reminder Planner

`engine.payment_reminders.plan_payment_reminders` is stateless. The backend caller supplies invoice ID, payment status, timezone-aware due/current timestamps, reminder counts, and the last customer/account notification timestamps. It returns template keys and idempotency keys; it never stores invoice or contact history.

Default policy: upcoming notice within three days of due date, overdue notice after a one-day grace period, customer reminder cooldown of seven days, maximum three customer reminders, and Accounts escalation three days after the due date with a seven-day escalation cooldown. All values are configurable through `ReminderPolicy`.

Paid, settled, unverified, and pending-verification payments do not produce customer reminders. Pending/unverified payments should instead trigger an internal Accounts workflow from the backend event. The backend must persist notification counts/timestamps and enforce the returned idempotency keys; without that source state, repeat suppression cannot be guaranteed across process restarts.

## Trigger/Action Framework

`engine.workflow_automation.WorkflowEngine` matches backend-supplied event types and simple payload filters to registered action handlers. It is intentionally in-memory and stateless: it has no queue, scheduler, CRM storage, authentication, durable execution log, retry policy, or cross-process deduplication. The source system must provide stable event IDs; handlers must use backend/API idempotency. This is an integration point, not yet a user-configurable workflow product.

Proposed trigger names to align with the backend owner include `booking.payment_submitted`, `invoice.pending_approval`, `payment.verified`, `payment.due`, `payment.overdue`, `lead.created`, and `document.expiring`. These are proposals, not existing events.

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

The tests prove request payloads, bounded retry behavior, idempotency-key stability, acknowledgment gating, reminder scheduling/cooldowns, and event/action matching. They do not prove the external Make scenario or backend APIs are configured.