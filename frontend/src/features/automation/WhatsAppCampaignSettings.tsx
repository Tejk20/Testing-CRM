import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { objectResponse } from './service.ts'

type Sender = { configured: boolean; phone_number_id: string; can_manage: boolean; can_launch: boolean }
const base = '/api/v1/integrations/automation/whatsapp/'
const button = 'min-h-10 rounded-md border border-line px-3 text-sm font-semibold disabled:opacity-50'
const input = 'mt-1 w-full rounded-md border border-line bg-canvas p-2 text-sm'

export function WhatsAppCampaignSettings({ formUrl }: { formUrl: string | null }) {
  const { identity } = useLiveSession()
  return <Settings key={identity?.organization.id} formUrl={formUrl} />
}

function Settings({ formUrl }: { formUrl: string | null }) {
  const { session } = useLiveSession()
  const [sender, setSender] = useState<Sender | null>(null)
  const [phoneId, setPhoneId] = useState('')
  const [token, setToken] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void session.client.request({ path: base + 'sender/', method: 'GET' },
      objectResponse<Sender>, { signal: controller.signal }).then((data) => {
        if (!controller.signal.aborted) {
          setSender(data)
          setPhoneId(data.phone_number_id)
        }
      }).catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(djangoErrorMessage(cause))
      })
    return () => controller.abort()
  }, [session])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setCode('')
    try {
      setSender(await session.client.request({
        path: base + 'sender/', method: 'PUT',
        json: { phone_number_id: phoneId.trim(), access_token: token.trim() },
      }, objectResponse<Sender>))
      setToken('')
    } catch (cause) {
      setError(djangoErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function authorize() {
    setBusy(true)
    setError('')
    setCode('')
    try {
      const result = await session.client.request({ path: base + 'campaign/code/', method: 'POST' },
        objectResponse<{ code: string }>)
      setCode(result.code)
    } catch (cause) {
      setError(djangoErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return <section className="space-y-4 rounded-lg border border-line bg-paper p-5">
    <h2 className="font-semibold">Automated WhatsApp campaigns</h2>
    <p className="text-sm text-ink-soft">Use your organization’s Meta WhatsApp Business sender to send approved templates after reviewing an Excel upload.</p>
    {error && <p role="alert" className="text-sm text-ink">{error}</p>}
    {sender && <p role="status" className="text-sm">{sender.configured ? 'Meta sender credentials saved.' : 'No Meta sender configured.'}</p>}
    {sender?.can_manage && <form onSubmit={save} className="space-y-3">
      <label className="block text-sm font-medium">Meta Phone Number ID
        <input className={input} value={phoneId} onChange={event => setPhoneId(event.target.value)} inputMode="numeric" pattern="[0-9]{5,32}" required />
      </label>
      <label className="block text-sm font-medium">Meta access token
        <input className={input} type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} maxLength={2048} required />
      </label>
      <button className={button} disabled={busy}>Save sender</button>
    </form>}
    {sender?.configured && sender.can_launch && formUrl && <div className="space-y-3 border-t border-line pt-4">
      <button className={button} type="button" disabled={busy} onClick={() => void authorize()}>Generate campaign code</button>
      {code && <>
        <label className="block text-sm font-medium">One-time campaign code
          <input className={input} readOnly value={code} onFocus={event => event.currentTarget.select()} />
        </label>
        <p className="text-sm text-ink-soft">Paste this code into the automated campaign form. It expires in 30 minutes and authorizes one batch.</p>
        <a className="inline-block underline" href={formUrl} target="_blank" rel="noopener noreferrer">Open automated WhatsApp campaign</a>
      </>}
    </div>}
    {!formUrl && <p className="text-sm text-ink-soft">The automated campaign form URL is missing from this deployment.</p>}
  </section>
}
