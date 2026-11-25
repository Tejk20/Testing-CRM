import { useEffect, useState } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { objectResponse } from './service.ts'

type Digest = {
  date: string
  timezone: string
  followups: { overdue: number; due_later_today: number } | null
  overdue_manual_tasks: number
  manual_tasks_due_later_today: number
  unassigned_tasks: number
}

export function CeoDigestCard() {
  const { session } = useLiveSession()
  const [digest, setDigest] = useState<Digest | null>(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void session.client.request({ path: '/api/v1/integrations/automation/ceo-digest/', method: 'GET' }, objectResponse<Digest>, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDigest(data) })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(djangoErrorMessage(cause)) })
    return () => controller.abort()
  }, [session, refresh])

  return (
    <SectionCard disclosure={{ initiallyOpen: true }} title="Work that needs attention" description="See what is overdue, what is due later today, and which tasks still need someone assigned."
      action={<button type="button" className="rounded-md border border-line px-3 py-2 text-sm font-medium" onClick={() => { setError(''); setDigest(null); setRefresh((value) => value + 1) }}>Refresh summary</button>}>
      {error ? <p role="alert" className="text-sm text-muted">{error}</p> : digest ? (
        <div className="space-y-3">
          <p className="text-xs text-muted">{digest.date} ({digest.timezone})</p>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div><dt className="text-sm text-muted">Overdue Sales follow-ups</dt><dd className="text-xl font-semibold">{digest.followups?.overdue ?? 'Unavailable'}</dd></div>
            <div><dt className="text-sm text-muted">Overdue manual tasks</dt><dd className="text-xl font-semibold">{digest.overdue_manual_tasks}</dd></div>
            <div><dt className="text-sm text-muted">Unassigned tasks</dt><dd className="text-xl font-semibold">{digest.unassigned_tasks}</dd></div>
          </dl>
          <p className="text-sm text-muted">Due later today: {digest.followups?.due_later_today ?? 'unavailable'} Sales follow-ups and {digest.manual_tasks_due_later_today} manual tasks.</p>
          <a href="#ceo-action-center" onClick={() => {
            const details = document.getElementById('ceo-action-center')?.closest('details')
            if (details) details.open = true
          }} className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4">Go to task assignments</a>
        </div>
      ) : <p role="status" className="text-sm text-muted">Loading summary...</p>}
    </SectionCard>
  )
}
