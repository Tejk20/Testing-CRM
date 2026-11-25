# Native CEO action centre

The live CEO dashboard now includes an action centre backed by Django. Employees see their assigned work and personal in-app notifications in Sales, Accounts or Operations. CEO/Admin can create manual tasks, assign active employees to the matching role-based department, and view history. Department names are role categories, not a replacement employee/department database.

## Automatic workflow

- A pending Sales follow-up due before the end of the organization's current day creates one automation task. Its original assignee is retained when that person has an active eligible membership.
- Committed follow-up changes refresh the projection. A scheduled sweep handles time-based deadlines, bulk updates that bypass signals, missed callbacks and changed memberships.
- The assignee receives an internal notification. Unassigned work flags the CEO. Work overdue by 24 hours escalates once per task cycle to active CEOs.
- Completing/cancelling the source closes its task. Reopening reuses the same task with a new cycle. Original Sales records remain authoritative. The assigned salesperson can complete the follow-up through the existing `/api/v1/followups/{id}/complete/` endpoint; CEO cannot bypass that endpoint's owner/role checks.
- Manual tasks support assignment and completion, with optimistic versions and event history. Only CEO/Admin can create and assign them. Employees can see/complete only their own department tasks. Notifications are recipient-private.

No rule sends email, approves payments, verifies receipts or issues invoices. Existing Make scenarios and Gmail credentials are not used by this scheduler. Accounts/Operations automatic business-event rules are future work; their current action tasks are manually assigned. The existing dashboard's browser-demo financial sections remain separately labelled.

## Run locally

From `backend`, after installing dependencies and applying the integrations migration:

```powershell
.\.venv\Scripts\python.exe manage.py run_automation_actions --watch --interval 60
```

Without `--watch`, it performs one sweep. Keep the worker running for automatic deadline checks. Restart it after reboot; no OS scheduled task or production deployment has been installed. Optional backend environment setting: `AUTOMATION_TASK_ESCALATE_HOURS=24` (1–720). Task rules operate only for active organizations with valid Automation licenses; Sales projections additionally require CRM licensing. Browser polling reads cached tasks every 30 seconds and does not run rules or contact external services. `Check priorities now` explicitly runs a native sweep for the signed-in manager's organization.

The scheduled path uses an expiring organization lease; task-source uniqueness prevents duplicate tasks and notice keys suppress repeated notifications. Failed transactions roll back task history and notifications together. A missed callback is repaired by the next sweep. This is eventual consistency, not a cross-service transaction. Large deployments should replace the development polling process with a supervised worker and test contention on the deployment database.

## APIs

All paths start with `/api/v1/integrations/automation/action-center/`; all require authenticated membership and Automation entitlement.

| Path | Method | Purpose |
| --- | --- | --- |
| empty | GET | Bounded task list, counts, department workload and personal notifications |
| `run/` | POST | Manager-only native rule sweep |
| `tasks/` | POST | Manager-only task creation with UUID `idempotency_key` |
| `tasks/{id}/` | POST | Versioned `assign` or `complete` for manual tasks |
| `tasks/{id}/history/` | GET | Authorized task history |
| `notices/{id}/read/` | POST | Mark your own notification read |

Lists show up to 100 tasks and 30 notifications; aggregate counts cover all authorized tasks. There is no editable department directory, employee-target tracking, arbitrary third-party event ingestion or automatic payment/invoice mutation.

## Safe demonstration

From repository root:

```powershell
.\backend\.venv\Scripts\python.exe demo_action_center.py
```

The demo forces an in-memory database, creates synthetic records, blocks network connections, demonstrates task creation → employee notification → CEO escalation → source completion/automatic closure, and reports zero real emails. It never modifies the real database.
