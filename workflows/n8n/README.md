# Run the CRM and n8n locally

From the repository root in PowerShell:

```powershell
.\scripts\start-crm.ps1
```

The launcher starts Django on port 8012, the CRM frontend on localhost:5174, and n8n on 5678. It reuses running services and checks that the published campaign form responds. It does not import, publish, or execute a workflow.

## First-time setup after cloning

1. Set up the Django virtual environment and database using [the backend guide](../../backend/README.md), including migrations and plan seeding. Run `npm.cmd ci` in `frontend`.
2. Install the n8n version used to test these workflow exports, `npm.cmd install --global n8n@2.48.7`. Run the launcher and open [n8n](http://localhost:5678). On a fresh n8n instance the final form check reports 404 until the workflow is published.
3. Import [CRM Excel email preview](crm-excel-email-preview.json). Attach an OpenRouter credential to **Personalize with OpenRouter** and a Gmail OAuth2 credential to **Send each email with Gmail**. For Gmail, use n8n's redirect URL `http://localhost:5678/rest/oauth2-credential/callback`. Credentials are stored in n8n and are absent from the workflow export.
4. Publish the campaign workflow. Leave the disabled **Upload workbook** webhook disabled. The CRM uses the authenticated **Upload customers to send** form at `/form/crm-excel-email-campaign`.
5. Open [Excel email campaign](http://localhost:5174/live/excel-email-campaign) in the signed-in CRM. Enter a campaign prompt, open the upload form, sign in to n8n if prompted and submit an Excel file with `Name` and `Email` columns. Submission triggers n8n to prepare drafts. Gmail sends only after the review page is confirmed with `SEND`.

The CEO digest uses a separate workflow. For a hosted CRM, set `VITE_N8N_EXCEL_EMAIL_FORM_URL` to the published HTTPS form URL before building the frontend. Keep local environment files, credentials, and n8n databases outside Git.

## Send a CEO digest during a demo

Import `crm-ceo-digest-demo.json` as a separate workflow. In **Read scoped CRM digest** and **Send CEO digest with Gmail**, select the same credential types used by the scheduled digest and save the workflow. Run **Send demo now** manually. The email uses the current CRM counts, goes to the configured CEO digest recipient, and has a **[DEMO]** subject prefix. This workflow does not need to be published.
