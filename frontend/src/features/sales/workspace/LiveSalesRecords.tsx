import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight } from 'lucide-react'
import { Badge } from '@/components/ui/Badge.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { createRecordsService, type ResourceKind } from '@/features/records/service.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { toServiceError } from '@/lib/api/errors.ts'
import { formatNumber } from '@/lib/format.ts'

function LiveRecordSummary({ kind }: { kind: ResourceKind }) {
  const { session, identity } = useLiveSession()
  const allowed = !!identity && hasPermission(identity, kind, 'read')
  const service = useMemo(() => createRecordsService(session.client, kind), [session, kind])
  const [attempt, setAttempt] = useState(0)
  const [snapshot, setSnapshot] = useState<{ key: string; count: number | null; error?: unknown } | null>(null)
  const key = JSON.stringify([identity?.organization.id, kind, allowed, attempt])
  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    service.list(1, '', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setSnapshot({ key, count: data.count }) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, count: null, error }) })
    return () => controller.abort()
  }, [service, allowed, key])
  const current = snapshot?.key === key ? snapshot : null
  const label = kind === 'leads' ? 'leads' : 'customers'
  const loading = allowed && !current
  return (
    <div className="min-w-0 space-y-3">
      <dl aria-label={'Live ' + label} aria-busy={loading}>
        <MetricCard label={'Live ' + label} value={loading ? '…' : formatNumber(allowed ? current?.count ?? null : null)}
          description={!allowed ? 'Your role does not include access to these records.' : loading ? 'Loading the count from Django…' : current?.error ? 'Live count unavailable; no sample count is substituted.' : 'Total records in your organization, returned by Django.'} />
      </dl>
      {current?.error != null && <FormNotice kind="error"><p>{djangoErrorMessage(current.error)}</p>{toServiceError(current.error).retryable && <button type="button" onClick={() => setAttempt((value) => value + 1)} className="mt-2 font-medium underline underline-offset-4">Retry {label} count</button>}</FormNotice>}
      {allowed && <Link to={kind === 'leads' ? '/live/sales/leads' : '/live/crm'} className="inline-flex min-h-10 items-center gap-1 rounded-sm text-sm font-medium underline underline-offset-4">
        {kind === 'leads' ? 'Manage live leads' : 'Open live customers'}<ArrowUpRight size={15} aria-hidden="true" />
      </Link>}
      <p role="status" className="sr-only">{loading ? 'Loading live ' + label + '.' : current?.error ? 'Live ' + label + ' count unavailable.' : ''}</p>
    </div>
  )
}

export function LiveSalesRecords() {
  return (
    <SectionCard title="Live CRM records" description="Your connected leads and customers. These counts are independent of the browser-only workflow below." action={<Badge tone="positive">Django API</Badge>}>
      <div className="grid gap-5 sm:grid-cols-2"><LiveRecordSummary kind="leads" /><LiveRecordSummary kind="customers" /></div>
    </SectionCard>
  )
}
