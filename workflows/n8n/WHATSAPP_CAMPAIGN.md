# WhatsApp campaign setup

## Personalized drafts for manual sending

Import and publish `crm-whatsapp-personalized-drafts.json`. In **Draft with OpenRouter**, select your existing n8n OpenRouter credential. On a hosted CRM, set `VITE_N8N_WHATSAPP_DRAFTS_FORM_URL` to the published HTTPS form URL before building. Local development uses `http://localhost:5678/form/crm-whatsapp-drafts`.

Upload an `.xlsx` file with `Name`, `Phone` and `WhatsApp Opt In` headers and up to 10 eligible contacts. Format phone numbers as text with a leading plus and country code, and use `Yes` for recipients who opted in. Add an optional `Context` column for relevant details. OpenRouter receives the prompt, names and optional context. The dedicated phone column stays in n8n.

Review each draft, click **Open in WhatsApp**, confirm the recipient and press **Send**. A link opens a prefilled chat using the WhatsApp account signed in on your device.

## Automated sending through Meta

1. Run the CRM backend migrations and configure the existing `AUTOMATION_MAIL_ENCRYPTION_KEY` Fernet key for encrypted credentials. Preserve the existing key if Gmail credentials are already encrypted with it.
2. Import the updated `crm-whatsapp-campaign.json` in n8n and publish it. Keep its upload form restricted to authorized n8n users. **Send approved template** calls the local CRM backend. For a hosted deployment, point this node at the CRM backend's HTTPS endpoint.
3. In the CRM's **Excel email campaign → Automated WhatsApp campaigns** section, an organization CEO or admin saves their Meta Phone Number ID and access token. The credential stays in the CRM backend. A CEO, admin, or Sales user can generate a 30-minute, single-use campaign code. Copy it into the n8n form.
4. Select an approved Meta template with one positional body parameter for the customer's name, and enter its name and language in the form. For hosted CRM deployments, set `VITE_N8N_WHATSAPP_FORM_URL` to the published form URL before rebuilding.
5. Upload an `.xlsx` workbook whose first sheet has `Name`, `Phone`, and `WhatsApp Opt In`. Use international phone numbers stored as text, and enter `Yes` only for recipients who agreed to receive the campaign. A batch supports up to 10 eligible, unique recipients.
6. Review the recipients and template before typing `SEND`. Start with one opted-in test recipient. The results show Meta acceptance, rejection, or an unconfirmed response. Check WhatsApp delivery before issuing a new code for any uncertain recipient.

The CRM records provider acceptance and message IDs. Delivery webhooks, charging customers, and live automated replies require additional integration.

The Excel email campaign runs under its existing workflow and form URL.

## Twilio trial demo

Import `crm-whatsapp-twilio-demo.json`. Select the existing OpenRouter credential on **Draft with OpenRouter**. On **Send approved Twilio template**, select a Basic Auth credential with the Twilio Account SID as username and Auth Token as password. Keep both credentials in n8n. Publish the workflow to activate the CRM link. For hosted CRM, set `VITE_N8N_WHATSAPP_TWILIO_DEMO_FORM_URL` to the published HTTPS form URL.

Use a verified test recipient connected to the trial sender. Copy the sender and a Twilio-provided template's Content SID from the trial console. Enter the numbered template variables in JSON, for example `{"1":"2026/12/15","2":"11:00 AM"}` for an appointment template that expects a date and time. Use `{name}` inside a variable value only if the approved template expects a name there. The form shows the AI draft and the variables to be sent separately. Type `SEND` to submit one test message. Check Twilio Logs and the test phone for delivery.

Twilio trial access expires 30 days after signup and has limited included units. Twilio supplies the templates for its trial. The AI draft can be shown during the demo, while actual trial delivery uses the selected approved template.

## Provider decision for the live demo

| Provider | Requirements and limitations | Cost basis |
| --- | --- | --- |
| Twilio trial | Active trial, WhatsApp testing sender, verified and linked recipient, and a Twilio-provided template with the correct Content SID. The trial restricts custom outbound text. Use one recipient and verify delivery on the receiving phone. | Limited included trial units for 30 days from signup. Published standard Twilio pricing is USD 0.005 per inbound or outbound WhatsApp message plus applicable Meta fees. Check the trial's remaining units before sending. |
| Meta Cloud API | Organization-owned WhatsApp Business Account, active Phone Number ID and access token, approved template, and any verification and billing required by Meta. The original Snatcho test sender was restricted. | Meta charges for delivered marketing messages according to recipient market and message category. Use Meta's current rate card to estimate the campaign cost. |

Sources checked 10 December 2026. [Twilio trial restrictions](https://www.twilio.com/docs/usage/trials/try-out-whatsapp), [Twilio pricing](https://www.twilio.com/en-us/whatsapp/pricing), [Meta pricing](https://business.whatsapp.com/products/platform-pricing).
