import { useEffect, useMemo, useRef, useState } from 'react'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { DjangoApiError, djangoErrorMessage } from '@/lib/api/django.ts'
import { AutomationWorkspace, type EmailContext } from './AutomationWorkspace.tsx'
import { createAutomationService } from './service.ts'

/** Opening the mailbox never sends or synchronizes mail. */
export function EmbeddedEmailPanel({ context }: { context?: EmailContext }) {
  const { identity } = useLiveSession()
  return <EmailPanelBody key={identity?.user.id + ':' + identity?.organization.id} context={context} />
}

function EmailPanelBody({ context }: { context?: EmailContext }) {
  const { session, identity } = useLiveSession()
  const api = useMemo(() => createAutomationService(session.client), [session])
  const [open, setOpen] = useState(false), [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const identityKey = identity?.user.id + ':' + identity?.organization.id
  useEffect(() => () => { controller.current?.abort() }, [])

  function toggle() {
    controller.current?.abort()
    if (open) { setOpen(false); setReady(false); setError(''); return }
    setOpen(true); setReady(false); setError('')
    const current = new AbortController()
    controller.current = current
    void api.status(current.signal).then(() => { if (!current.signal.aborted) setReady(true) }).catch((cause: unknown) => {
      if (current.signal.aborted) return
      setError(cause instanceof DjangoApiError && cause.code === 'MODULE_NOT_LICENSED'
        ? 'Gmail is available here, but your organization’s current plan does not include Automation. An administrator must enable Automation access before you can connect your mailbox.'
        : djangoErrorMessage(cause))
    })
  }
  return <SectionCard title="Gmail & email automation" description={context ? 'Email this contact using your own connected Gmail mailbox.' : 'Connect your Gmail, read your inbox and compose or reply without leaving this workspace.'}
    action={<button type="button" className="min-h-11 rounded-md border border-line px-4 text-sm font-medium" aria-expanded={open} onClick={toggle}>{open ? 'Close Gmail' : 'Open Gmail'}</button>}>
    {!open ? <p className="text-sm text-muted">Open Gmail to connect your account or prepare an email. Nothing is sent automatically.</p>
      : error ? <p role="alert" className="text-sm">{error}</p>
        : !ready ? <p role="status" className="text-sm">Checking your mailbox access…</p>
          : <AutomationWorkspace key={identityKey + ':' + (context?.recordId ?? 'mailbox')} embedded context={context} />}
  </SectionCard>
}
