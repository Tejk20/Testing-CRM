# Batch 7 CRM automation handoff

## Repository and architecture

- The local checkout is on `crm-automation` at `ccaedea`. Its configured origin is [Snatcho-Labs/Analytical-CRM](https://github.com/Snatcho-Labs/Analytical-CRM). Earlier project discussion referenced [Snatcho-Labs/CRM](https://github.com/Snatcho-Labs/CRM). Confirm the target repo and branch before merging. This checkout contains local changes, including new WhatsApp workflow exports. Remote availability of the current work was unverified during this handoff.
- The native Automation module is already mounted in the CRM's Django REST Framework backend. Reuse `backend/apps/integrations/automation/`, `backend/apps/integrations/models/`, and the React/TypeScript UI in `frontend/src/features/automation/`. It runs with the CRM app, its database, authentication, and licensing.
- The Excel campaign, WhatsApp drafts, and digest delivery use separate n8n workflows under `workflows/n8n/`. Campaign forms can run on a configured n8n instance independently of Django. The CEO digest workflow needs the CRM backend. The Streamlit analytics workspace and historical Make.com/browser demos are separate from this handoff's live automation paths.

## Current state

| Feature | Status |
| --- | --- |
| Follow-ups and task notifications | The native workspace shows due and overdue Sales follow-ups. Action Center projects eligible follow-ups into tasks, creates in-app notices, handles manual department assignments, and escalates overdue tasks. |
| Accounts workload | The native workspace exposes pending payment verification and approval counts, subject to Finance access. |
| Payment reminders and overdue receivables | Live balance-based reminder drafts, scheduled sends, and receivables alerts are pending. Reuse the Batch 6 finance services for invoice state and outstanding balances. |
| Direct Gmail | Native OAuth connection, inbox sync, compose/reply, preview, explicit send, delivery history, and Gmail Sent reconciliation are implemented. A local one-message send was confirmed during development. |
| Excel email campaign | n8n reads a workbook, drafts with OpenRouter, previews, and sends individual emails through Gmail after explicit approval. One-recipient delivery was tested locally. The 50-recipient limit and grouped draft handling were tested with simulated drafts. Live batch delivery and CRM campaign history remain open. |
| CEO exception digest | Tenant-scoped reads, scheduled n8n workflow and a separate manual demo workflow exist. Counts cover Sales follow-ups, manual tasks and unassigned tasks. Verify the schedule and sender in the target environment. |
| WhatsApp | Personalized OpenRouter drafts open prefilled chats for manual sending. A local draft was generated. The separate Meta template-send draft and Twilio test work do not establish automated delivery. Meta's test sender is restricted pending business verification. Twilio authentication passed, but the trial template picker is blocked. |
| Other | External enquiry intake and marketing preparation are in the existing integrations package. Live marketing-provider reporting and a general-purpose rules engine are pending. |

## CRM data and integration points

| Source | Fields or capabilities needed |
| --- | --- |
| Organization and membership | Organization ID, slug, name, timezone and active state. Employee/user ID, email, role and active state. Active license and module access. |
| Prospect / Lead, Customer and FollowUp | Tenant and record IDs, name, permitted contact email, status, owner/assignee, follow-up due timestamp, and deletion state where applicable. The current workspace reads these via Django ORM and role-aware selectors. |
| Booking / Deal and DealPayment | Tenant and record IDs, booking reference/title and status, payment review state, and source relationships. Confirm the Batch 6 mapping if the latest models differ. |
| Invoice, receivable and receipt | For the pending reminder feature, expose a canonical read through existing finance services or endpoints. It should supply invoice/customer IDs, invoice number, state, due date, currency, authoritative outstanding amount, and the permitted billing contact. It must account for approved receipts, reversals and credits. Recheck before send. |

**What I need from Batch 6:** Please share the branch and OpenAPI or service contract for invoice detail, outstanding balance, and receipt approval/reversal. Also confirm the lifecycle states and whether those actions already produce domain events. When the models are in the same Django deployment, use selectors/services so we can avoid adding a second finance API. If the backend is deployed separately, agree on a tenant-scoped REST read and authenticated events before introducing routes.

The first finance workflow should generate Accounts review tasks or drafts. Proposed reconciliation triggers are invoice issue, invoice cancellation or adjustments, and receipt approval or reversal. A scheduled scan is also needed because an invoice can become overdue without a database write. These are proposed integration points. No payment event subscription or automated reminder send is currently wired.

## Existing API contracts

Base path is `/api/v1/integrations/automation/`. Use the CRM REST API and its existing success envelope. Interactive requests use the normal CRM bearer token and resolved tenant context.

| Method and relative path | Purpose |
| --- | --- |
| GET `workspace/?limit=20` | Role-scoped follow-ups, contacts, draft bookings and payment review queues. |
| GET `action-center/`, `action-center/mine/`, `action-center/sections/{section}/` | Action Center, assigned tasks and department views. |
| POST `action-center/tasks/`, `action-center/tasks/{task_id}/` | Create/assign a task, or assign, complete or delete with its current version. |
| POST `action-center/run/` | Run the native reconciliation as an authorized manager. |
| GET `action-center/tasks/{task_id}/history/`; POST `action-center/notices/{notice_id}/read/` | Task history and marking a notice read. |
| GET `email-templates/`; POST `email-drafts/` | Native contextual email drafts using a template key and record UUID. |
| GET `mailbox-status/`; POST `mail/oauth/start/`, `mail/oauth/complete/`, `mail/sync/`, `mail/disconnect/` | Mailbox setup and sync. OAuth completion accepts `state` and `code`. |
| GET `mail/messages/`, `mail/drafts/{draft_id}/`, `mail/deliveries/`; POST `mail/drafts/`, `mail/drafts/{draft_id}/send/`, `mail/deliveries/{delivery_id}/reconcile/` | Draft, send and reconcile manual Gmail messages. |
| GET `ceo-digest/`; GET `ceo-digest/scheduled/` | Interactive CEO digest and scheduled read. The scheduled API uses `X-CRM-Digest-Key` and server-configured organization slug and active CEO recipient. |

Example request to `POST mail/drafts/`

```json
{"to":"qa@example.test","subject":"CRM test","body":"This is a local integration test."}
```

Example request to `POST mail/drafts/{draft_id}/send/`. Use this dry run first. A live send requires `dry_run: false`, explicit `confirm_send: true`, and enabled backend policy.

```json
{"idempotency_key":"6e01d10a-5b1e-4741-aecc-c2fd07f34185","dry_run":true,"confirm_send":false}
```

Example dry-run response

```json
{"success":true,"data":{"mode":"dry_run","state":"not_sent","preview":{"to":"qa@example.test","subject":"CRM test","body":"This is a local integration test."}}}
```

Example scheduled CEO digest response

```json
{
  "success": true,
  "data": {
    "organization": "Example Company",
    "date": "2026-12-06",
    "timezone": "Asia/Kolkata",
    "followups": {"overdue": 2, "due_later_today": 1},
    "overdue_manual_tasks": 1,
    "manual_tasks_due_later_today": 0,
    "unassigned_tasks": 1,
    "recipient": "ceo@example.test"
  }
}
```

Example proposed finance read model, for contract discussion

```json
{
  "invoice_id":"86b68fbd-ae30-4b7d-98f7-2985bc30cd52",
  "invoice_number":"INV-001",
  "customer_id":"6e0480b5-882f-4aab-9208-a49ac56803b8",
  "status":"issued",
  "due_date":"2026-12-01",
  "currency":"INR",
  "outstanding_amount":"7500.00",
  "billing_email":"qa@example.test"
}
```

## Jobs, storage and failure handling

- Follow-up save/delete triggers reconciliation after the Django transaction commits. Run `run_automation_actions` for a catch-up pass or `--watch` for polling and time-based escalation. `sync_automation_mailboxes` is a separate one-pass command suitable for an external scheduler. Neither command sends email. The CEO digest export has its own 09:00 Asia/Kolkata n8n trigger and reads the CRM via REST.
- Native automation uses the CRM database for tasks, notices, run state, audit history, mailbox data, drafts and delivery reservations. Mail credentials and message payloads are encrypted. SQLite supports local development. Use the CRM's PostgreSQL configuration in production. n8n needs its own persistent storage for workflows and credentials. Campaign previews and outcomes are currently handled in n8n. A shared campaign audit/retry ledger in Django is pending.
- The current paths do not require a new Redis or Celery queue. Wait for agreement on volume, delivery semantics and ownership before adding a worker. For durable financial reminders, use CRM records with a unique organization/invoice/reminder key and persist work state and provider outcomes. Reuse an existing outbox if the Batch 6 backend already publishes suitable events.
- Interactive reads/writes enforce authenticated active membership, organization isolation, active Automation entitlement and role/resource permissions. Finance access is checked separately. Action Center management is CEO/admin scoped and assignments must target eligible members. Direct Gmail binds the sender to the signed-in user's email. For hosted campaigns, use per-organization sender routing and credential separation before allowing multiple tenants through a shared n8n deployment.
- Tasks use unique source keys, run leases, version checks and deduplicated notices. Direct Gmail claims a send before calling Google, protects drafts with idempotency and a quota, and records rejected or uncertain outcomes. For uncertain sends, reconcile against Gmail Sent rather than retrying automatically. Excel/WhatsApp inputs filter duplicate recipients within an upload. Cross-upload deduplication and durable scheduled-digest send deduplication are still open.

## Local setup and tests

Use [backend setup](../backend/README.md) for the Python virtual environment, `backend/requirements/local.txt`, migrations and plan seeding. Use Node.js/npm for `npm.cmd ci` under `frontend` and the repo-tested n8n install `npm.cmd install --global n8n@2.48.7`. Start the CRM and n8n from the repo root with `.\scripts\start-crm.ps1`. Import and publish the appropriate exports as documented in the [n8n runbook](../workflows/n8n/README.md) and [WhatsApp setup](../workflows/n8n/WHATSAPP_CAMPAIGN.md).

From `backend`, after configuring its virtual environment:

```powershell
python manage.py test tests.test_automation_mail tests.test_action_center tests.test_public_enquiry tests.test_marketing_preparation --settings=config.settings.test --noinput
python manage.py run_automation_actions
python manage.py sync_automation_mailboxes
```

All 131 targeted Django tests passed locally. The tests use synthetic records and mock Google transport. For integration smoke tests, use a test tenant, approved recipients and provider accounts dedicated to testing.

| Configuration | Names or resource |
| --- | --- |
| CRM/backend | Standard Django configuration in the backend guide, including `SECRET_KEY`, `DATABASE_URL` and `ALLOWED_HOSTS` for deployment. The local launcher sets `VITE_API_BASE_URL`. |
| Native Gmail | `AUTOMATION_GMAIL_ENABLED`, `AUTOMATION_GMAIL_CLIENT_ID`, `AUTOMATION_GMAIL_CLIENT_SECRET`, `AUTOMATION_GMAIL_REDIRECT_URI`, `AUTOMATION_MAIL_ENCRYPTION_KEY`, `AUTOMATION_GMAIL_ENABLE_SEND`, `AUTOMATION_GMAIL_APPROVED_RECIPIENTS`, `AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT`, `AUTOMATION_GMAIL_DAILY_LIMIT`. Register the actual CRM OAuth callback in Google Cloud. |
| Tasks and CEO digest | `AUTOMATION_TASK_ESCALATE_HOURS`, `AUTOMATION_CEO_DIGEST_TOKEN`, `AUTOMATION_CEO_DIGEST_ORG_SLUG`, `AUTOMATION_CEO_DIGEST_RECIPIENT`. Store the matching header value in n8n credentials. |
| n8n hosted forms | `VITE_N8N_EXCEL_EMAIL_FORM_URL`, `VITE_N8N_WHATSAPP_DRAFTS_FORM_URL`. Use the deployed HTTPS form URLs. |
| Provider integrations | OpenRouter and Gmail OAuth2 credentials in n8n. Automated WhatsApp additionally needs an authorized sender, credential and approved template. |

## Remaining integration work

1. Confirm the destination repository and align the latest Batch 6 models with the existing Automation selectors. Keep the existing route prefix and permission checks.
2. Implement Accounts reminder drafts and overdue alerts from authoritative finance data. Add tests for partial payments, reversed receipts, duplicate events and tenant isolation.
3. Verify deployed callback/form URLs, the CEO schedule and credentials. Agree on campaign audit history and retry behavior before enabling bulk sends for customers.
4. Complete WhatsApp sender onboarding and verify one approved-template delivery before enabling automated campaigns. The manual draft workflow is usable independently.

Interactive API docs are served at `/api/docs/` and the schema at `/api/schema/` on the Django server. Some Automation responses are documented as generic objects, so consult the existing serializers and services for exact payloads. Keep provider credentials, encryption keys and local databases out of Git.
