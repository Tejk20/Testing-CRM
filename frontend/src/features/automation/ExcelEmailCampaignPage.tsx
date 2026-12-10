import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { ActionCenter } from './ActionCenter.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { WhatsAppCampaignSettings } from './WhatsAppCampaignSettings.tsx'

const configuredForm = import.meta.env.VITE_N8N_EXCEL_EMAIL_FORM_URL?.trim()
const localForm = 'http://localhost:5678/form/crm-excel-email-campaign'

function campaignFormUrl(value: string | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    if (url.username || url.password || url.hash) return null
    if (url.protocol === 'https:' || (url.protocol === 'http:' && local)) return url.href
  } catch {
    return null
  }
  return null
}

export function ExcelEmailCampaignPage() {
  const [prompt, setPrompt] = useState('')
  const formUrl = campaignFormUrl(configuredForm || (import.meta.env.DEV ? localForm : ''))
  const whatsappUrl = campaignFormUrl(
    import.meta.env.VITE_N8N_WHATSAPP_DRAFTS_FORM_URL?.trim()
      || (import.meta.env.DEV ? 'http://localhost:5678/form/crm-whatsapp-drafts' : ''),
  )
  const twilioDemoUrl = campaignFormUrl(
    import.meta.env.VITE_N8N_WHATSAPP_TWILIO_DEMO_FORM_URL?.trim()
      || (import.meta.env.DEV ? 'http://localhost:5678/form/crm-whatsapp-twilio-demo' : ''),
  )
  const uploadUrl = formUrl && prompt.trim() ? new URL(formUrl) : null
  uploadUrl?.searchParams.set('campaignPrompt', prompt.trim())

  return (
    <PageFrame title="Excel email campaign" description="Upload an Excel workbook, review personalized drafts, and send each customer a separate email." showStageNote={false}>
      <div className="space-y-6">
      <ActionCenter collapsible section="excel_campaign" />
      <section className="space-y-4 rounded-lg border border-line bg-paper p-5">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-soft">
          <li>Put <strong>Name</strong> and <strong>Email</strong> in the first row of the first sheet of an <strong>.xlsx</strong> file. Use up to 50 valid recipients per workbook. Use any other column names that describe the customer or campaign, such as <strong>preferred_destination</strong> or <strong>interests</strong>.</li>
          <li>Write your email prompt below, then open the upload form and sign in to n8n if prompted. Upload the workbook and review the drafts and skipped rows.</li>
          <li>Type <strong>SEND</strong> and click <strong>Send emails</strong> only when the drafts are ready.</li>
        </ol>
        {formUrl ? (
          <div className="space-y-3">
            <label htmlFor="campaign-prompt" className="block text-sm font-semibold">What should the emails say?</label>
            <textarea
              id="campaign-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              maxLength={1200}
              rows={5}
              aria-describedby="campaign-prompt-help"
              placeholder="Write a warm post-trip follow-up. Mention each customer’s destination if provided, thank them for booking with us, and invite them to share feedback. Keep it under 100 words."
              className="w-full rounded-md border border-line bg-canvas p-3 text-sm text-ink"
            />
            <p id="campaign-prompt-help" className="text-xs text-muted">{prompt.length}/1200 characters. OpenRouter receives your prompt, customer names, and up to 30 eligible columns per row. Email address columns, identifiers, and common sensitive fields are excluded. Upload only data you want used for drafting.</p>
            {uploadUrl ? (
              <a href={uploadUrl.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface">
                Open upload form <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : <button type="button" disabled className="min-h-11 rounded-md border border-line px-4 text-sm font-semibold text-muted opacity-60">Open upload form</button>}
          </div>
        ) : <p role="status" className="text-sm text-muted">The campaign upload form has not been configured for this CRM deployment.</p>}
      </section>
      <WhatsAppCampaignSettings formUrl={campaignFormUrl(
        import.meta.env.VITE_N8N_WHATSAPP_FORM_URL?.trim()
          || (import.meta.env.DEV ? 'http://localhost:5678/form/crm-whatsapp-campaign' : ''),
      )} />
      {whatsappUrl && (
        <section className="space-y-3 rounded-lg border border-line bg-paper p-5">
          <h2 className="text-base font-semibold">Personalized WhatsApp messages</h2>
          <p className="text-sm text-ink-soft">Upload opted-in contacts, enter a prompt, and review each draft before opening its chat in WhatsApp.</p>
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface">
            Open WhatsApp draft form <ExternalLink size={16} aria-hidden="true" />
          </a>
          {twilioDemoUrl && <div className="space-y-2 border-t border-line pt-3">
            <p className="text-sm text-ink-soft">Twilio’s 30-day trial demo previews an AI draft and sends one approved template with personalized fields to a verified test recipient.</p>
            <a href={twilioDemoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-line bg-canvas px-4 text-sm font-semibold text-ink hover:bg-surface">
              Open Twilio trial demo <ExternalLink size={16} aria-hidden="true" />
            </a>
          </div>}
        </section>
      )}
      </div>
    </PageFrame>
  )
}
