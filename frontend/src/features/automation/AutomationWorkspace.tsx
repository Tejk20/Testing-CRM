import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ActionCenter } from './ActionCenter.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { ApiError } from '@/lib/api/errors.ts'
import { createAutomationService, isOAuthReply, oauthAuthorizationUrl, rejectedBeforeSend } from './service.ts'
import type { Delivery, Draft, InboxItem, MailContent, MailStatus, Template, Workspace } from './service.ts'
import { MailSendFeedback, MailSendHistory } from './MailSendFeedback.tsx'

const button = 'rounded border px-3 py-2 text-sm disabled:opacity-50'
const field = 'w-full rounded border bg-surface p-2 text-ink'
const titles: Record<string, string> = { followups: 'Pending follow-ups', people_to_contact: 'People to contact', draft_bookings: 'Draft bookings', accounts_review: 'Accounts review' }

export type EmailContext = { recordId: string; name: string; templateKey: 'customer_followup_v1' | 'prospect_followup_v1' }

export function AutomationWorkspace({ embedded = false, context }: { embedded?: boolean; context?: EmailContext } = {}) {
  const { session } = useLiveSession()
  const api = useMemo(() => createAutomationService(session.client), [session])
  const [work, setWork] = useState<Workspace | null>(null)
  const [mail, setMail] = useState<MailStatus | null>(null)
  const [items, setItems] = useState<InboxItem[]>([])
  const [total, setTotal] = useState(0)
  const [history, setHistory] = useState<Delivery[]>([])
  const [showInbox, setShowInbox] = useState(false), [showHistory, setShowHistory] = useState(false)
  const [sendResult, setSendResult] = useState<Delivery | null>(null)
  const inboxRegion = useId()
  const [templates, setTemplates] = useState<Template[]>([])
  const [selected, setSelected] = useState<MailContent | null>(null)
  const [to, setTo] = useState(''), [subject, setSubject] = useState(''), [body, setBody] = useState('')
  const [reply, setReply] = useState<string | undefined>()
  const [saved, setSaved] = useState<{ draft: Draft; key: string } | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const alive = useRef(true), mutex = useRef(false)
  const popup = useRef<Window | null>(null), oauthState = useRef('')

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const [overview, status, inbox, deliveries, catalog] = await Promise.all([
      api.workspace(signal), api.status(signal), api.inbox(signal), api.history(signal), api.templates(signal),
    ])
    if (!alive.current || signal?.aborted) return
    setWork(overview); setMail(status); setItems(inbox.items); setTotal(inbox.count)
    setHistory(deliveries.items); setTemplates(catalog.templates)
  }, [api])

  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    void refresh(controller.signal).catch((cause: unknown) => { if (!controller.signal.aborted) setError(djangoErrorMessage(cause)) })
    // Read the CRM cache only. Provider synchronization is a separate worker/manual action.
    const timer = window.setInterval(() => { void refresh(controller.signal).catch(() => {}) }, 60000)
    return () => { alive.current = false; controller.abort(); window.clearInterval(timer); popup.current?.close(); oauthState.current = '' }
    // Session access revisions unmount this protected screen when identity or permission changes.
  }, [refresh])

  const action = useCallback(async (work: () => Promise<void>) => {
    if (mutex.current) return
    mutex.current = true; setBusy(true); setError(''); setNotice('')
    try { await work() } catch (cause) { if (alive.current) setError(djangoErrorMessage(cause)) }
    finally { mutex.current = false; if (alive.current) setBusy(false) }
  }, [])

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (!isOAuthReply(event, window.location.origin, popup.current, oauthState.current)) return
      const expected = oauthState.current
      oauthState.current = ''; popup.current?.close(); popup.current = null
      if (event.data.error) { setError('Google authorization was cancelled. No mailbox was connected.'); return }
      void action(async () => { await api.complete(expected, event.data.code); await refresh(); if (alive.current) setNotice('Your Gmail mailbox is connected. Use Sync inbox to load recent messages.') })
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [api, action, refresh])

  function invalidate() { setSaved(null); setConfirmed(false); setAttempted(false); setSendResult(null) }
  function fill(input: { to: string; subject: string; body: string }, replyId?: string) {
    if (!alive.current) return
    setTo(input.to); setSubject(input.subject); setBody(input.body); setReply(replyId); invalidate()
  }
  function connect() {
    if (mutex.current) return
    popup.current?.close()
    popup.current = window.open('about:blank', 'snatcho-mail-oauth', 'popup,width=620,height=760')
    if (!popup.current) { setError('Allow the authorization popup and try Connect again.'); return }
    void action(async () => {
      try {
        const result = await api.connect()
        if (!alive.current || !popup.current) return
        oauthState.current = result.state
        popup.current.location.href = oauthAuthorizationUrl(result.authorization_url, result.state)
      } catch (cause) { popup.current?.close(); popup.current = null; oauthState.current = ''; throw cause }
    })
  }

  const content = <div className="space-y-6">
      {!embedded && <ActionCenter collapsible section="automation" />}
      {error && <p role="alert" className="rounded border border-red-400 p-3">{error}</p>}
      {notice && <p role="status" className="rounded border p-3">{notice}</p>}
      {!work && !error && <p>Loading your workspace…</p>}
      {context && <section className="space-y-2 rounded border p-4"><h3 className="font-semibold">Email {context.name}</h3><p className="text-sm">Create a follow-up draft using this CRM record. You can review and edit it before sending.</p><button className={button} type="button" disabled={busy || !templates.some((template) => template.key === context.templateKey)} onClick={() => { void action(async () => { fill(await api.templateDraft(context.templateKey, context.recordId)) }) }}>Prepare personalized follow-up</button></section>}
      {!embedded && <div className="grid items-start gap-6 md:grid-cols-2">
        {work && Object.entries(work.sections).map(([key, section]) => <SectionCard key={key} disclosure={{ initiallyOpen: key === 'followups' }} title={titles[key] ?? key}>
          {!section.available ? <p className="text-sm">This source is not available for your role or plan.</p> : <>
            <p className="my-2">{section.pending ?? section.count ?? ((section.pending_verification ?? 0) + (section.pending_approval ?? 0))} pending{section.overdue !== undefined ? ` · ${section.overdue} overdue` : ''}</p>
            <ul className="space-y-3">{section.items?.map((item) => <li key={item.id} className="border-t pt-2">
              <span>{item.contact_name ?? item.name ?? item.title ?? 'Payment review'}{item.status ? ` · ${item.status}` : ''}{item.due_at ? ` · ${new Date(item.due_at).toLocaleString()}` : ''}</span>
              {templates.filter((template) => (key === 'people_to_contact' && template.key === 'prospect_followup_v1') || (key === 'followups' && template.record_type === 'followup')).map((template) => <button key={template.key} type="button" className={button + ' ml-2'} disabled={busy} onClick={() => { void action(async () => { fill(await api.templateDraft(template.key, item.id)) }) }}>{template.label}</button>)}
            </li>)}</ul>
          </>}
        </SectionCard>)}
      </div>}
      {!embedded && <p className="text-sm text-muted">General employee task assignment and invoice queues await their backend APIs. This screen does not approve payments or issue invoices.</p>}
      <SectionCard title="My Gmail inbox" disclosure={{ initiallyOpen: true }}>
        <div className="space-y-3">
        <p>{mail?.connected ? `Connected: ${mail.address}` : 'No personal mailbox connected.'}</p>
        {mail && !mail.configuration_ready && <p>{mail.reason} Existing Make campaign connections do not authorize access to personal inboxes.</p>}
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || !mail?.configuration_ready} onClick={connect}>Connect my Gmail</button>
          <button className={button} disabled={busy || !mail?.connected} onClick={() => { if (window.confirm('Disconnect your mailbox and clear its cached messages and drafts from the CRM?')) void action(async () => { await api.disconnect(); setSelected(null); fill({ to: '', subject: '', body: '' }); await refresh() }) }}>Disconnect</button>
          <button className={button} disabled={busy || !mail?.connected} onClick={() => { void action(async () => { await api.sync(); await refresh(); if (alive.current) setNotice('Inbox synchronized.') }) }}>Sync inbox</button>
          <button className={button} disabled={busy || !mail?.connected} onClick={() => { if (window.confirm('Reload the latest 50 inbox messages? Cached message links in existing reply drafts will be cleared.')) void action(async () => { await api.sync(true); setSelected(null); await refresh() }) }}>Refresh recent inbox</button>
          <button className={button} disabled={busy} onClick={() => { void action(() => refresh()) }}>Refresh workspace</button>
          <button type="button" className={button} aria-expanded={showInbox} aria-controls={inboxRegion} onClick={() => setShowInbox((value) => !value)}>{showInbox ? 'Hide inbox' : `Show inbox (${total})`}</button>
        </div>
        <p className="text-sm">Recent inbox: {total} cached messages · {showInbox ? 'showing up to 50' : 'messages hidden'}. Last sync: {mail?.last_synced_at ? new Date(mail.last_synced_at).toLocaleString() : 'not yet synchronized'}.</p>
        {showInbox && <div id={inboxRegion} className="grid gap-4 lg:grid-cols-2">
          <ul className="max-h-96 space-y-2 overflow-auto">{items.map((item) => <li key={item.id}><button disabled={busy} className={'w-full rounded border p-3 text-left ' + (item.read ? '' : 'font-semibold')} onClick={() => { void action(async () => { const detail = await api.detail(item.id); await api.read(item.id); if (alive.current) setSelected(detail); await refresh() }) }}>{item.subject || '(No subject)'}<span className="block text-sm font-normal">{item.from}</span></button></li>)}{items.length === 0 && <li>No cached inbox messages.</li>}</ul>
          {selected && <article className="space-y-3 rounded border p-3"><h3 className="font-semibold">{selected.subject}</h3><p>{selected.from}</p><pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words font-sans text-sm">{selected.body}</pre><button className={button} disabled={busy} onClick={() => fill({ to: selected.from, subject: selected.subject.startsWith('Re:') ? selected.subject : 'Re: ' + selected.subject, body: '' }, selected.id)}>Reply</button></article>}
        </div>}
        </div>
      </SectionCard>
      <SectionCard title={reply ? 'Reply to selected message' : 'Compose email'} disclosure={{ initiallyOpen: true }}>
        <div className="space-y-3">
        {mail?.send_quota && <p className="text-sm">CRM send allowance: {mail.send_quota.used} of {mail.send_quota.limit} attempts used in the last 24 hours · {mail.send_quota.remaining} remaining.{mail.send_quota.remaining === 0 && mail.send_quota.next_available_at ? ` Next slot: ${new Date(mail.send_quota.next_available_at).toLocaleString()}.` : ''}</p>}
        {reply && <p className="text-sm">The server resolves the original sender and thread when you preview this reply.</p>}
        <label className="block">To<input className={field} type="email" value={to} disabled={busy || Boolean(reply)} onChange={(event) => { setTo(event.target.value); invalidate() }} /></label>
        <label className="block">Subject<input className={field} value={subject} maxLength={998} disabled={busy || Boolean(reply)} onChange={(event) => { setSubject(event.target.value); invalidate() }} /></label>
        <label className="block">Message<textarea className={field} rows={8} maxLength={100000} value={body} disabled={busy} onChange={(event) => { setBody(event.target.value); invalidate() }} /></label>
        <div className="flex flex-wrap gap-2"><button className={button} disabled={busy || !body.trim() || (!reply && (!to || !subject)) || !mail?.configuration_ready} onClick={() => { void action(async () => { const draft = await api.save({ to, subject, body, ...(reply ? { reply_to_id: reply } : {}) }); const key = crypto.randomUUID(); await api.preview(draft.id, key); if (alive.current) { setSaved({ draft, key }); setConfirmed(false); setAttempted(false); setNotice('Preview ready. No email has been sent.') } }) }}>Save & preview without sending</button>
        <button className={button} disabled={busy} onClick={() => fill({ to: '', subject: '', body: '' })}>New message</button></div>
        {saved && <div className="space-y-3 rounded border p-3"><p>To: {saved.draft.to}</p><p>Subject: {saved.draft.subject}</p><pre className="whitespace-pre-wrap break-words font-sans text-sm">{saved.draft.body}</pre>
          <label className="flex gap-2"><input type="checkbox" checked={confirmed} disabled={busy || attempted} onChange={(event) => setConfirmed(event.target.checked)} />I confirm this recipient and message and want to send one email.</label>
          <button className={button} disabled={busy || attempted || !confirmed || !mail?.send_enabled} onClick={() => { void action(async () => { setAttempted(true); setSendResult(null); try { const result = await api.send(saved.draft.id, saved.key); if (alive.current) { setSendResult(result); if (result.state !== 'sent') setNotice(`Send state: ${result.state}. Check history; no automatic retry will occur.`) } } catch (cause) {
            let rejected = false
            if (cause instanceof ApiError && cause.status === 400) {
              try { rejected = rejectedBeforeSend(cause, await api.draft(saved.draft.id), saved.draft.id) } catch { /* Keep uncertain outcomes blocked. */ }
            }
            if (alive.current) {
              setAttempted(!rejected)
              setError(rejected ? 'The CRM rejected this request before a send was reserved. No email was sent for this draft. Check the send allowance and recipient details before trying again manually.' : 'The result is unconfirmed. Check send history before taking further action. Do not resend this message.')
            }
          } await refresh() }) }}>Send once</button>
        </div>}
        <MailSendFeedback result={sendResult} recipient={saved?.draft.to ?? ''} />
        {!mail?.send_enabled && <p className="text-sm">{mail?.send_quota?.remaining === 0 ? 'Your CRM 24-hour send allowance is used up. No new message can be sent until a slot becomes available.' : 'Sending is unavailable until your Gmail connection and administrator settings are ready.'}</p>}
        </div>
      </SectionCard>
      <MailSendHistory items={history} expanded={showHistory} onToggle={() => setShowHistory((value) => !value)} busy={busy} connected={mail?.connected ?? false} onReconcile={(id) => { void action(async () => { const result = await api.reconcile(id); await refresh(); if (alive.current) setNotice(result.state === 'sent' ? `Email successfully sent to ${result.recipient ?? 'the recorded recipient'}. Confirmed in Gmail.` : 'No matching sent message found. Outcome remains unresolved; nothing was resent.') }) }} />
    </div>
  return embedded ? content : <PageFrame title="Automation & inbox" description="Your pending CRM work and your own mailbox. Email sending always requires confirmation." width="full" showStageNote={false}>{content}</PageFrame>
}
