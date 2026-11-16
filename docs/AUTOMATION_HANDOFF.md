# Automation handoff for integration/frontend-backend

This update adds automation libraries, synthetic demos and tests to the existing
frontend/backend branch. It preserves app.py, frontend/, backend/, business
models, authentication, migrations, ingestion and shared dependency pins.
It does not wire new controls into the React UI or add Django API endpoints.
The frontend/backend owners must provide that authenticated integration seam.
This document describes the current automation; older prototype documentation
may describe earlier Make scenarios or retry behavior.

## Run without external services

From the repository root, using its Python environment:

```powershell
python -m unittest discover -s tests -v
python demo_sprint2.py
python demo_payment_notifications.py
```

These demos use synthetic data, temporary metadata databases and mock/dry-run
outputs. They do not read live credentials, send emails or mutate backend data.
Verification on 15 November 2026: 101 root Python unit tests passed on the
combined integration tree; both local demos completed successfully. This does
not claim execution of Django database tests or frontend browser tests.
Dependencies are already present in root requirements.txt; backend dependencies
and frontend packages are unchanged.

## Outbound campaign handoff

The existing Make scenario is 8404161, webhook 4049022, with exactly four modules:
Custom Webhook (1) -> OpenRouter (10) -> Gmail (6) -> Webhook Response (11).
Existing connections and the model deepseek/deepseek-r1-0528 are preserved.
Sequential processing is off because Make reported that the response module is
unsupported in sequential mode. No Make blueprint or live URL is stored in Git.

Set MAKE_OUTBOUND_WEBHOOK_URL and MAKE_OUTBOUND_WEBHOOK_API_KEY through secure
deployment configuration. The API key is sent in x-make-apikey; credential
references and Make API tokens are not webhook secrets. Never commit values.
Neither the template .env.example nor this library loads a .env automatically.

The automation-owned local prototype sender is outbound_campaign.py. Its
customer source is the ignored crm_database.db beside the module. It is not an
adapter for the Django customer database and must not create a second payment
or customer database for the integrated application. Backend owners must supply
the authoritative customer/API adapter before enabling it in their application.

For an explicitly selected and approved recipient, the caller must use:

```python
trigger_outbound_campaign(
    webhook_url=secure_webhook_url,
    webhook_api_key=secure_webhook_key,
    template_key="travel_reengagement_v1",
    customer_ids=[selected_customer_id],
    recipient_confirmed=True,
    max_http_attempts=1,
    request_timeout=120,
)
```

This is an integration signature, not a command to execute against live data.
Do not run it without explicit approval for the actual selected recipient.
The existing shared UI remains unchanged and does not automatically forward
these new arguments. Never bulk-select real recipients based on address syntax.
Reserved example/test addresses are rejected on this confirmed-send path.

The payload contains name, email, preferred_destination, last_booking_date,
loyalty_tier, interests and automation with event outbound_campaign.requested,
template_key, idempotency_key, llm_context, approval_scope selected_recipient,
and fallback_email_body. The key is currently outbound-customer-<local row ID>;
canonical tenant/customer/campaign keying is required for a multi-tenant adapter.

Make uses the OpenRouter body when nonblank and the truthful profile template
otherwise. It HTML-escapes email content and sends no CC/BCC. The response after
Gmail succeeds is HTTP 200 JSON with status sent, original idempotency_key,
actual Gmail delivery_id and content_source openrouter or template_fallback.
Fallback notices are disclosed to callers. A Gmail send is not inbox delivery.
Only a matching final acknowledgement with an ID changes Pending to Sent.

The confirmed-send path makes one HTTP attempt, follows no redirects, and blocks
redispatch after ambiguous results. SQLite BEGIN IMMEDIATE claims prevent two
local CRM workers from dispatching the same key. The four-module Make scenario
has no durable server-side replay guard: sequential mode alone never provided
deduplication. Do not replay webhook requests directly, retry uncertain sends,
or enable the legacy default three-attempt path without downstream deduplication.
Cross-host deployment needs shared idempotency storage and reconciliation.

## Verified evidence and limits

The local campaign ledger recorded a matching Make acknowledgement for customer
2 on 15 November 2026, with Gmail ID 1a1e01610382a1a8. This is send acceptance;
it does not establish receipt by that recipient. Customer 1's receipt was
explicitly confirmed by the user and reconciled separately with that provenance;
no Gmail ID was invented for it. These examples are evidence, not fixtures to
resend. No customer datasets, runtime databases or credentials are included.

Customer 7's later run stopped at generated-body validation before Gmail. The
fallback mapping repair passed local tests and Make configuration validation,
but its updated live path has not yet had a separately approved send test.
Do not describe all future/live integration as verified from local mock tests.

## Payment and workflow automation

demo_payment_notifications.py demonstrates four dry-run flows: payment due to
customer, payment submitted to Accounts, payment rejected to Sales, and payment
approved to Accounts invoice-preparation review. The framework includes durable
event_id deduplication, stale-event handling, cooldowns, Decimal balance
validation and restart-safe execution metadata. See PAYMENT_NOTIFICATION_DEMO.md.

Payment snapshots and balances stay backend-owned. Automation never verifies or
approves payments, creates invoices, changes amounts or sends real payment
notifications. Live use still requires the backend's final versioned event
schema, authenticated ingress, authoritative balance/due-date snapshots,
approved notification channels/recipients and invoice APIs owned by the backend.
