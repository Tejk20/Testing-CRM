# Automation development roadmap — Tejas

15 November 2026. Inspection only; no campaign, webhook, scheduler, Python job, email or notification was run. EXISTING means code exists; PARTIAL means disconnected/incomplete; PROPOSED means design for agreement; BLOCKED names a dependency. Event/API names below are proposals unless explicitly identified as existing prototype payloads.

## Existing implementation

| Status | Evidence | Verified capability / gap |
| --- | --- | --- |
| EXISTING prototype | `outbound_campaign.py`: `import_customers`, `trigger_outbound_campaign` | Reads/writes root `crm_database.db` table `existing_customers`, deduplicates import by normalized name+email and sends pending audience rows through configured Make webhook. This is separate SQLite data without organization or Django customer UUIDs. Not an enterprise customer source. |
| EXISTING prototype | `_post_with_retries`, `_is_confirmed_send` in that file | Three attempts, timeout 10 seconds, exponential sleeps for request errors/429/5xx; same `outbound-customer-<local row>` key. Sent only after HTTP 200 + status sent/delivered + matching key. A 200 alone is not success. No real provider delivery was verified. |
| EXISTING helper | `engine/email_templates.py` | Two travel templates and truthful structured LLM context with subject/body shape; no LLM invocation. Customer details are declared data, not instructions. Not a multi-tenant template editor. |
| EXISTING helper | `engine/workflow_automation.py` | In-memory event ID/type/payload, enabled rule/filter matching, registered actions, safe error result. No tenant authorization, scheduler, durable queue, retries or cross-process deduplication. |
| EXISTING helper | `engine/payment_reminders.py` | Pure planner for unpaid/due/overdue/partially_paid invoice-like input; timezone-aware timestamps, cooldown/count rules, upcoming/overdue template keys and Accounts escalation. It does not fetch invoices, store counters or send anything. |
| BLOCKED | `backend/apps/integrations/models/outbox_event.py`, `events/services.py`, `events/tasks.py`, `automation/services.py`, `backend/apps/notifications/models.py`, `services.py`, `tasks.py` | Docstrings/scaffolds; notification/automation URL lists are empty. `backend/config/celery.py` configures Celery/Redis but no working delivery path is present. |

**PARTIAL tests inspected:** `tests/test_outbound_campaign.py` uses a temporary SQLite audience and mocked requests; covers payload, matching acknowledgments, retry key stability, missing configuration and duplicate import. `tests/test_workflow_automation.py` covers action registration, filters, disabled rules and safe errors. `tests/test_payment_reminders.py` covers scheduling/cooldowns, paid/unverified suppression and naive-time rejection. None proves live delivery, backend events, tenant safety, durable retries or production idempotency. Tests were not executed in this task. `backend/apps/integrations/tests/test_api.py`, `test_services.py`, `test_models.py` are empty.

## Important PARTIAL risks

- Root audience IDs and `Sent` flag do not identify organization/campaign/template run. Stable local keys aid retries, but cannot serve as cross-tenant/campaign identity. Retain the prototype; do not silently migrate/copy that audience into Django or expose it to enterprise tenants.
- Current sender depends on Make deduplicating repeated delivery requests. A timeout after a real send can leave an uncertain outcome; local Pending is not proof that no email went out. Logs are not a durable business delivery history.
- Reminder planner emits `payment_upcoming_v1`/`payment_overdue_v1`; those keys are not renderable templates in `engine/email_templates.py`. Rendering/approval/recipient contracts are missing.
- Planner requires due/current timestamps with equal UTC offsets. For organizations with DST, normalize calculation instants to UTC and keep an IANA organization zone for scheduling/rendering; test transitions. Do not infer enterprise timezone safety from the current narrow check.
- Current planner deliberately ignores unverified/pending-verification statuses. Preserve that separation: staff payment-submission alerts and customer receivable reminders are different workflows.

## PROPOSED first use cases / dependency gates

| Status | Trigger/use case | Authoritative prerequisite | Priority / consumer |
| --- | --- | --- | --- |
| PROPOSED | `payment.submitted` → internal Accounts queue notification | Sarvesh commits submission + outbox event and eligible Accounts membership list | P1 after finance APIs; highest immediate workflow value |
| PROPOSED | `payment.verified`, `payment.approved`, `payment.rejected` → Sales status notification | Independent backend decisions/audit, explicit two-stage states | P1 after review APIs; no real-funds claim beyond recorded state |
| BLOCKED | `prospect.created`, `prospect.followup_due` → assignment/upcoming/overdue reminders | Persisted Lead assignment/follow-up task due/completion APIs and scheduler policy | P2; Sales recipient, manager escalation only by approved policy |
| BLOCKED | `booking.confirmed` → handoff notification | Canonical confirmed Deal and Operations handoff/assignment contract | P2; internal before external confirmation email |
| BLOCKED | `invoice.issued`, `payment.overdue` → customer notice/reminder | Issued invoice/allocation/outstanding/due/source contracts, approved templates/recipient consent | P2/P3; recheck current obligation before send |
| PROPOSED | Aged queues/material data-quality exceptions → management alerts | Defined thresholds, coverage and appropriate authorized recipients | P3; avoid alerting on incomplete/demo metrics |

Automation must not subscribe to localStorage writes or public demo routes. Real operational events originate only from committed Django changes. A browser notification preview must not create a delivery attempt.

## PROPOSED event/outbox contract

Suggested envelope:

```json
{
  "event_id": "server UUID",
  "event_type": "payment.submitted",
  "event_version": 1,
  "organization_id": "verified tenant UUID",
  "occurred_at": "UTC ISO timestamp",
  "aggregate_type": "deal_payment",
  "aggregate_id": "payment UUID",
  "aggregate_version": 3,
  "actor_id": "verified user UUID",
  "correlation_id": "request/workflow ID",
  "payload": {"deal_id": "UUID", "customer_id": "UUID", "status": "PENDING_ACCOUNTS_VERIFICATION"}
}
```

The example is **PROPOSED**, not an existing JSON response. Amount/currency and document/version references can be included only for authorized consumers; default to IDs and minimal state, not contact/financial history. Actor/org/time are server-owned. `payment.submitted` already appears as an **audit action** in `backend/apps/finance/services.py`; that does not constitute a delivered event. Align vocabulary/version with Sarvesh rather than assuming all requested event names already exist.

**PROPOSED publication:** insert OutboxEvent in the same transaction as business mutation + audit. Rollback emits nothing. Dispatcher claims pending rows using safe database locking/leases, attempts delivery, and records next_attempt_at/attempt count/error category. Uniqueness ties event ID to one domain transition; aggregate version supports ordering. Delayed/out-of-order consumers re-fetch current authorized state before a decision or reminder.

**PROPOSED delivery:** at-least-once, bounded exponential backoff with jitter, retry transient failures/429 honoring Retry-After, dead-letter after configured attempts, reviewed retry tool. No promise of exactly-once external transport. Persist a unique `(organization,event,handler,recipient,channel,template_version)` delivery key; send that key to a provider that supports dedupe. Record pending/processing/sent/failed/uncertain plus attempts/timestamps/provider receipt. Unknown acknowledgment stays uncertain and is reconciled; do not blindly repeat a customer message. Mark delivered only from an authenticated provider contract that actually supports that state.

**PROPOSED infrastructure:** start with DB-backed outbox and one supervised dispatcher/management worker. Existing Celery/Redis can run dispatch later when deployment capacity and retries are owned. Do not introduce Kafka, a separate workflow service or browser-driven scheduling. Enqueueing a Celery task after commit alone is not a durable outbox.

**PROPOSED security:** verified tenant/membership scoped selectors; worker establishes explicit tenant context and service permissions; allowlisted action handlers/templates/destinations. Never accept a browser-supplied org/recipient/webhook URL as authority. Use signed scoped service authentication if a remote consumer is approved; rotate secrets through environment/secret management, not source files. Store no JWTs/SMTP secrets or raw PII in event error logs.

## PROPOSED notification delivery phases

| Phase / status | Work and ownership | Acceptance |
| --- | --- | --- |
| 1 PROPOSED Internal notifications | Sarvesh: persisted recipient/scoped Notification/read state/API; Tejas: deterministic recipient rules/templates and idempotent handlers; Pranav: list/count/read/error UI after contract | Submission alerts appear once for eligible Accounts; decisions once for responsible Sales; membership revocation hides access; no email infrastructure needed. |
| 2 BLOCKED Email | Requires approved provider/Make sandbox, approved transactional templates and delivery acknowledgment contract. Tejas owns sender/retry/audit; no paid service introduced here. | Dry-run by default, test recipients only, idempotent retry/uncertain reconciliation, approved contact preferences and no sensitive details by default. |
| 3 BLOCKED Scheduled reminders | Requires invoice obligations, approved allocation/settlement and due timezone policy from Accounts/Sarvesh | Re-fetch paid/disputed/cancelled obligations before send; maximum reminders/cooldown persisted transactionally; due/rescheduled tasks don't notify twice. |
| 4 PROPOSED Additional channels | Only after business approval, channel consent and operational ownership | Channel-specific rate limits, recipient preferences, delivery failure/opt-out handling. No SMS/WhatsApp is assumed. |

Suggested **PROPOSED** frontend API: `GET /api/v1/notifications/` with pagination/read filter, `GET /api/v1/notifications/unread-count/`, `POST /api/v1/notifications/{id}/read/`. Response: ID/type, safe title/body, record reference, created_at/read_at and permitted app link. Reads/mutations are limited to the active recipient/tenant; no arbitrary recipient parameter. Read action is idempotent; revoked record links must still enforce underlying permissions. No route is wired until Sarvesh registers it.

Preferences distinguish essential internal workflow information from optional marketing; external marketing opt-out and suppression apply before each attempt. Rate-limit per tenant/recipient/channel, use quiet hours/timezone where appropriate, aggregate noisy reminders and retain an auditable reason for suppression. Accounts defines amounts/disputes/overdue/reminder policy; Tejas does not derive money truth from template input or browser totals.

## Prioritized independent work and tests

1. **PROPOSED / Tejas independent:** document handler inputs, template versions/rendering, dry-run result shape and idempotency policy; harden pure dispatcher/planner tests without calling providers. Add reminder-template renderer and timezone/DST cases after policy agreement.
2. **BLOCKED / Sarvesh dependency:** active-tenant event/auth contract, durable outbox/recipient/notification persistence and payment API security fix. Agree same-transaction publication and lifecycle versions before connecting consumers.
3. **PROPOSED / joint internal slice:** payment submission → one Accounts notification → read acknowledgment. Test rollback, duplicate/out-of-order event, worker crash/lease expiry, permission revocation, other tenant access and handler failure without business-action rollback.
4. **BLOCKED / Pranav dependency:** notification UI only after list/count/read/error/link contract. Display API delivery states honestly; do not simulate successful email in the frontend.
5. **BLOCKED / Accounts decision:** invoice eligibility/status, partial balances, grace periods, disputed invoices, reminders/approver recipients and escalation rules. Test payment settled or invoice cancelled between planning and sending.
6. **PROPOSED / later:** approved provider sandbox test, bounded retries/dedupe/uncertain acknowledgment, campaign run IDs and consent/suppression. Customer campaigns and advanced rule builders wait until operational events and delivery logs are reliable.

No automation is live merely because these Python modules exist. Existing root documentation describes a prototype contract; the current Django models/services inventory in the backend roadmap takes precedence over stale statements that no payment models exist.
