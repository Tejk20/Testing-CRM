# Role-based native automation workspace

This first implementation adds authenticated Django read-only workspace APIs and
deterministic email drafts. No frontend source, payment/authentication business
logic, models, migrations or existing Make scenario is changed. Make is not used
for role checks, pending-work queries, calendar calculations or template rendering.

## Capabilities delivered

The CEO sees permitted organization records: pending/overdue follow-ups, prospects
requiring contact, draft bookings and payments awaiting Accounts verification or
approval. Sales sees its assigned follow-ups/prospects and own bookings/payments.
Accounts sees permitted booking/payment queues, not prospect follow-ups.
Operations does not inherit Sales access merely because it has generic task
permissions. Missing sources are identified as unavailable; zero is not presented
as proof that an unimplemented task or invoice queue is empty.

There is no automatic prioritization based on invented business data: follow-ups
are ordered by recorded due time, with record ID as a stable tiebreaker. Counts
cover all permitted pending records; the returned items are limited to 20 by
default and at most 100. Organization-local day boundaries use an IANA timezone,
including DST transitions. Task status, money and business records are not mutated.

## API contract for Pranav

All endpoints are under `/api/v1/integrations/automation/` and use the existing
JWT authentication and response envelopes. The membership, organization and
current role are rechecked by the backend, not taken from request bodies.
An active plan including `automation` is required. CRM and finance sections also
require their respective licensed modules and existing role read permissions.
This code does not silently upgrade a trial plan or alter membership permissions.

| Method and path | Behavior |
| --- | --- |
| `GET workspace/?limit=20` | User/organization/role, pending-work sections, source availability and capabilities |
| `GET email-templates/` | Only the current role's permitted templates |
| `POST email-drafts/` | Render a draft from an authorized backend record; no send or persistence |
| `GET mailbox-status/` | Current user's mailbox capability; currently explicitly disconnected |

Draft request example, with an actual authorized prospect UUID substituted:

```json
{
  "template_key": "prospect_followup_v1",
  "record_id": "00000000-0000-4000-8000-000000000001"
}
```

The response envelope's `data` contains `to`, empty `cc`/`bcc`, `subject`, plain
text `body`, template key/version, source record reference, `mode: "draft_only"`,
`sent: false` and `sender.mailbox_connected: false`. The address is resolved from
the backend record. Unknown request fields are rejected, including browser-chosen
organization, user role, sender, recipient, webhook URL and send flags. Foreign,
deleted or unauthorized records return 404. Disallowed templates return 403.
Missing or invalid email addresses return a validation error.

Templates:

- `prospect_followup_v1`: CEO/Admin or the assigned Sales user; backend prospect.
- `customer_followup_v1`: CEO/Admin or Sales linked through their active prospect
  or own booking; backend customer.
- `sales_update_request_v1`: CEO/Admin, addressed to an existing follow-up's
  current active assignee with prospect read permission.
- `task_reminder_v1`: CEO/Admin, same authorized assignee rule. It drafts a reminder;
  it does not assign a new task or change a due date.

Drafts do not infer booking history, destinations, loyalty benefits, payment
amounts, deadlines or confirmed bookings. The internal templates show the actual
recorded follow-up due time. No raw email headers or provider secrets are accepted.

Pranav can wire these contracts into the React workspace. No new React controls
are included in this change. Frontend display and button permissions must continue
to use backend decisions rather than simulated roles or localStorage business data.

## Run the demonstration and tests

From the repository root:

```powershell
.\backend\.venv\Scripts\python.exe demo_role_workspace.py
```

The script forces an in-memory test database, creates only synthetic organizations
and unusable-password users in that database, exercises real JWT-protected APIs,
and prints CEO/Sales/Accounts/Operations summaries and a CEO draft. Socket
connections are blocked. It does not connect to or alter the application's local
SQLite database, create real users, call Make/OpenRouter/Gmail or send messages.
The fixture loader refuses a non-memory database.

From `backend/`:

```powershell
.\.venv\Scripts\python.exe manage.py test tests.test_role_workspace --noinput
.\.venv\Scripts\python.exe manage.py test --noinput
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
```

## Explicit remaining work and ownership

Local verification on 19 November 2026: 28 focused workspace tests pass, the full
backend suite passes 77 tests, and the existing root suite passes 101 tests. The
synthetic standalone demo completed with zero provider calls and zero emails.
No frontend code or business/authentication models were changed.

- Per-user Gmail authorization and secure connection/token persistence are not
  configured. A shared Make Gmail connection is not authority to read or send as
  every CEO/employee. Inbox sync, threading, OAuth consent, revocation, message-ID
  deduplication and send permissions require an agreed per-user mailbox contract.
- There is no live send endpoint, inbox endpoint or automatic reply. Existing
  standalone campaign sending remains separate. No mailbox is implied connected
  because a draft contains a recipient or the user has the CEO role.
- Integrating actual provider delivery requires approved credentials and a
  separately approved controlled test. Native Gmail APIs or an approved Make flow
  can be used behind a provider adapter; deterministic business rules remain native.
- Generic employee tasks, notification/read state, invoice approval queues and
  durable business event publication remain backend-owned dependencies. No parallel
  task/payment/customer database, fake inbox or automatic financial action is added.
- All current workspace endpoints are read-only apart from the HTTP POST used to
  return an ephemeral draft. Durable delivery history and guarded live sending are
  a later slice; do not describe these drafts as sent email.
