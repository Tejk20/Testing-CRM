# CRM project notes

## What we built

- **Customer enquiry form.** A standalone page accepts enquiries without a CRM login. The selected topic routes submissions to Sales, Accounts, or Operations. Sales enquiries also create a prospect. Staff see the enquiry in their task queue, and the CEO can assign enquiries that have no department assignee.
- **Excel email campaigns.** n8n reads an uploaded workbook and uses the campaign prompt and customer data to draft personalized emails through OpenRouter. Staff review drafts before Gmail sends them.
- **CEO exception digest.** A separate n8n workflow prepares the CRM exception digest for email delivery.
- **CRM task management.** The CEO can assign and track tasks from the dashboard. Staff see their assigned work in their department.
- **CRM email and marketing preparation.** The code includes mailbox integration, email feedback, and marketing preparation tools.

## Run locally

1. Set up Django and the database using [the backend README](backend/README.md). Run migrations.
2. Install the frontend dependencies using [the frontend README](frontend/README.md).
3. Set `CRM_PUBLIC_ENQUIRY_ORG_SLUG` in `backend/.env` to the organization receiving enquiries.
4. Import and configure the workflows using [the n8n setup guide](workflows/n8n/README.md).
5. Run `./scripts/start-crm.ps1` in PowerShell.

| Service | Local address |
| --- | --- |
| CRM | http://127.0.0.1:5175/connect/login |
| Standalone customer form | http://127.0.0.1:5176/ |
| n8n | http://localhost:5678 |

For public use, host the contents of `customer-enquiry/` on a separate HTTPS site and route `POST /api/v1/public/enquiries/` on that site to Django, as the local Vite proxy does. Share a link with `?source=youtube` to record YouTube enquiries. The local address is for testing on your own computer.

## Related documentation

- [CEO Action Center](docs/CEO_ACTION_CENTER.md)
- [Role-based automation workspace](docs/ROLE_AUTOMATION_WORKSPACE.md)
- [Marketing preparation](docs/MARKETING_PREPARATION.md)

## Future changes

Add an entry whenever a feature or workflow changes. Record the date, the change, any setup or migration steps, and how it was verified.
