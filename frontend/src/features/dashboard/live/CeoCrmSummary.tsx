import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { leadStatuses } from '@/features/records/service.ts'
import { formatNumber } from '@/lib/format.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { consistentPipeline, createCeoCrmService, leadStatusDrilldown, type CeoCrmMetrics, type CrmMetric } from './crmMetrics.ts'

export function CeoCrmSummary() {
  const { identity, session } = useLiveSession()
  const service = useMemo(() => createCeoCrmService(session.client), [session])
  const [attempt, setAttempt] = useState(0)
  const [snapshot, setSnapshot] = useState<{ key: string; data: CeoCrmMetrics | null; error?: string } | null>(null)
  const key = JSON.stringify([identity?.user.id, identity?.organization.id, identity?.role, identity?.permissions, attempt])
  useEffect(() => {
    const requestedIdentity = session.getSnapshot().identity
    if (!requestedIdentity || requestedIdentity.role !== 'ceo') return
    const controller = new AbortController()
    service.load(requestedIdentity, { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setSnapshot({ key, data }) }).catch((cause: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, data: null, error: djangoErrorMessage(cause) }) })
    return () => controller.abort()
  }, [service, session, key])
  if (!identity || identity.role !== 'ceo') return null
  const current = snapshot?.key === key ? snapshot : null
  const data = current?.data?.organizationId === identity.organization.id && current.data.userId === identity.user.id ? current.data : null
  const consistent = data ? consistentPipeline(data) : false
  const pipeline = consistent && data?.pipeline.state === 'ready' ? data.pipeline.value : null
  const metric = (label: string, value: CrmMetric<number> | undefined, description: string) => <MetricCard label={label} value={!data ? current?.error ? '—' : '…' : formatNumber(value?.value ?? null)} description={!data ? current?.error ?? 'Loading Django count…' : value?.state === 'ready' ? description : value?.message ?? 'Unavailable'} />
  return <SectionCard title="Sales · live CRM" description="Current organization record counts from Django. Financial date filters below do not filter these counts." action={<Badge tone="positive">LIVE · Django</Badge>}>
    <div className="space-y-5" aria-busy={!current}>
      <div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className="text-xs text-muted">{data ? 'Fetched ' + new Date(data.loadedAt).toLocaleString('en-IN') + ' · point-in-time requests, not an atomic reporting snapshot' : current?.error ? 'Live CRM unavailable.' : 'Loading live CRM metrics…'}</p><button type="button" disabled={!current} onClick={() => setAttempt((previous) => previous + 1)} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium disabled:opacity-40">Refresh live CRM</button></div>
      {current?.error && <FormNotice kind="error">{current.error}</FormNotice>}
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Live Django CRM counts">
        {metric('Live customers', data?.customers, 'Full tenant customer count from API pagination metadata')}
        {metric('Live prospects', data?.leads, 'Full tenant prospect count; not just the first page')}
        <MetricCard label="Live open prospects" value={!current ? '…' : formatNumber(pipeline ? pipeline.new + pipeline.contacted + pipeline.qualified : null)} description="Current New + Contacted + Qualified statuses" />
        <MetricCard label="Live won prospects" value={!current ? '…' : formatNumber(pipeline?.won ?? null)} description="Current Won status; not recognized revenue or period conversion" />
      </dl>
      {data && [data.customers, data.leads, data.pipeline].some((result) => result.state === 'error') && <FormNotice kind="error"><p>Some live metrics could not be loaded. Unavailable counts are not replaced with demo figures.</p><ul className="mt-2 list-inside list-disc text-xs">{([['Customers', data.customers], ['Prospects', data.leads], ['Pipeline', data.pipeline]] as const).filter(([, result]) => result.state === 'error').map(([label, result]) => <li key={label}>{label}: {result.state !== 'ready' && result.message}</li>)}</ul></FormNotice>}
      {pipeline ? <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(200px,0.6fr)]"><HorizontalBarChart label="Live prospect status distribution" data={leadStatuses.map((status) => ({ id: status, label: status.charAt(0).toUpperCase() + status.slice(1), value: pipeline[status] }))} formatValue={formatNumber} unitLabel="records" valueLabel="Counts" />
        <nav aria-label="Inspect live prospect statuses" className="space-y-2"><p className="text-xs text-muted">Inspect the actual records for each status.</p>{leadStatuses.map((status) => <Link key={status} to={leadStatusDrilldown(status)} className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-line px-3 text-sm capitalize underline underline-offset-4">{status}<span className="tabular-nums">{formatNumber(pipeline[status])}</span></Link>)}</nav></div>
        : data ? <DataState kind={data.pipeline.state === 'error' ? 'error' : 'empty'} title={data.pipeline.state === 'ready' ? 'Pipeline changed while loading' : 'Live pipeline unavailable'} description={data.pipeline.state === 'ready' ? 'Status counts do not match the separately fetched total. Refresh live CRM before interpreting this distribution.' : data.pipeline.message} /> : !current?.error && <DataState kind="loading" title="Loading live prospect pipeline" description="Requesting the five supported prospect-status counts." />}
      {pipeline && data?.leads.value === 0 && <p className="text-sm text-muted">No live prospects yet. Create a fictional prospect in Sales to populate this distribution.</p>}
      <div className="flex flex-wrap gap-5 text-sm font-medium">{hasPermission(identity, 'customers', 'read') && <Link to="/live/crm" className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4">Open live customers</Link>}{hasPermission(identity, 'leads', 'read') && <Link to="/live/sales/leads" className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4">Open live prospects</Link>}</div>
    </div>
  </SectionCard>
}
