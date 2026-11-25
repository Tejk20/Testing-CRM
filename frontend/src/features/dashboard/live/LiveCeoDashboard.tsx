import { useEffect } from 'react'
import { Link } from 'react-router'
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { ActorLabel } from '@/features/sales/workflow/AuditHistory.tsx'
import { auditLabels } from '@/features/sales/workflow/audit.ts'
import { useDemoSales } from '@/features/sales/workflow/context.ts'
import { DemoWorkflowNotice } from '@/features/sales/workflow/DemoWorkflowNotice.tsx'
import { bookingStatusLabels } from '@/features/sales/workflow/model.ts'
import { PaymentStatusBadge } from '@/features/sales/workflow/PaymentStatusBadge.tsx'
import { formatWorkflowTime } from '@/features/sales/workflow/reviews.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { formatCurrency, formatNumber } from '@/lib/format.ts'
import { activityDrilldown, bookingDrilldown, canViewCeoWorkflow, selectCeoWorkflow } from './workflowOverview.ts'
import { CeoCrmSummary } from './CeoCrmSummary.tsx'
import { CeoPerformance } from './CeoPerformance.tsx'
import { ActionCenter } from '@/features/automation/ActionCenter.tsx'
import { CeoDigestCard } from '@/features/automation/CeoDigestCard.tsx'

const money = (paise: number | null) => formatCurrency(paise === null ? null : paise / 100, 'INR', 2)
const linkStyle = 'inline-flex min-h-10 items-center rounded-sm text-sm font-medium underline underline-offset-4'

function WorkflowOverview() {
  const { identity } = useLiveSession()
  const { data, error, store } = useDemoSales()
  if (!canViewCeoWorkflow(identity)) return <DataState kind="empty" title="Executive overview restricted" description="The CEO role and permission to read both bookings and payments are required. No workflow records are shown." />
  if (error || !data) return <DataState kind={error ? 'error' : 'loading'} title={error ? 'Browser workflow unavailable' : 'Loading browser workflow'} description={error ?? 'Reading this organization’s saved demo records.'} onRetry={error ? store.reload : undefined} />
  const overview = selectCeoWorkflow(data, identity)
  if (!overview) return <DataState kind="error" title="Organization data unavailable" description="The saved workflow does not match your active organization. No financial figures are shown." onRetry={store.reload} />
  const columns: TableColumn<(typeof overview.bookings)[number]>[] = [
    { id: 'booking', label: 'Booking / customer', render: (row) => <div className="max-w-64 whitespace-normal break-words"><p className="font-medium">{row.title}</p><p className="mt-1 text-xs text-muted">{row.customer} · {row.reference}</p></div> },
    { id: 'amount', label: 'Booked (INR)', align: 'right', render: (row) => money(row.amountPaise) },
    { id: 'verified', label: 'Verified (INR)', align: 'right', render: (row) => money(row.verifiedPaise) },
    { id: 'outstanding', label: 'Awaiting verification (INR)', align: 'right', render: (row) => money(row.outstandingPaise) },
    { id: 'status', label: 'Booking status', render: (row) => <Badge tone={row.status === 'verified' ? 'positive' : row.status === 'payment-rejected' ? 'negative' : row.status === 'pending-accounts' ? 'attention' : 'neutral'}>{bookingStatusLabels[row.status]}</Badge> },
    { id: 'details', label: 'Details', render: (row) => <Link className={linkStyle} to={bookingDrilldown(row.id)} aria-label={'Open Sales booking ' + row.reference}>Open booking</Link> },
  ]
  return <div className="space-y-6">
    <CeoPerformance data={data} identity={identity!} />
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs font-medium text-muted">Current workflow · all saved browser-demo records · INR · Not period-filtered</p><div className="flex flex-wrap gap-4"><Link className={linkStyle} to="/live/sales">Open Sales workspace</Link><Link className={linkStyle} to="/live/finance">Open Accounts workspace</Link></div></div>
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Browser-demo executive KPIs">
      <MetricCard label="Bookings" value={formatNumber(overview.bookingCount)} description="Local booking records in this organization" />
      <MetricCard label="Submitted payments" value={formatNumber(overview.submittedCount)} description="Pending + verified + rejected receipts" />
      <MetricCard label="Pending Accounts" value={formatNumber(overview.pending)} description={money(overview.amounts['pending-accounts']) + ' awaiting review'} />
      <MetricCard label="Rejected payments" value={formatNumber(overview.rejected)} description={money(overview.amounts.rejected) + ' in retained receipt history'} />
    </dl>
    {!overview.bookingCount ? <DataState kind="empty" title="No demo bookings yet" description="Create a fictional booking in Sales, record receipts and submit them to Accounts to populate this overview." /> : <div className="grid gap-6 lg:grid-cols-2">
      <SectionCard title="Booking value coverage" description="Current receipt coverage across all demo bookings.">
        <HorizontalBarChart label="Browser-demo booking coverage in INR" tone="positive" data={[
          { id: 'verified', label: 'Verified receipts', value: overview.verifiedPaise },
          { id: 'pending', label: 'Pending Accounts', value: overview.amounts['pending-accounts'] },
          { id: 'recorded', label: 'Recorded · not submitted', value: overview.amounts.recorded },
          { id: 'unrecorded', label: 'No active receipt', value: overview.unrecordedPaise },
        ]} formatValue={money} />
        <p className="mt-3 text-xs leading-5 text-muted">Outstanding includes pending, unsubmitted and uncovered amounts. Rejected receipts release coverage for a distinct replacement.</p>
      </SectionCard>
      <SectionCard title="Follow-up" description="Continue the workflow in the permitted Sales and Accounts workspaces.">
        <ul className="divide-y divide-line text-sm">
          <li className="pb-3"><p className="font-medium">{overview.pending} pending Accounts review</p><p className="mt-1 text-xs text-muted">{money(overview.amounts['pending-accounts'])} submitted without a decision</p><Link className={linkStyle} to="/live/finance?status=pending-accounts">Review pending payments</Link></li>
          <li className="py-3"><p className="font-medium">{overview.rejected} rejected receipts</p><p className="mt-1 text-xs text-muted">Inspect reasons before recording any distinct replacement.</p><Link className={linkStyle} to="/live/finance?status=rejected">Inspect rejected payments</Link></li>
          <li className="pt-3"><p className="font-medium">{overview.unsubmittedCount} receipts not submitted</p><p className="mt-1 text-xs text-muted">{money(overview.amounts.recorded)} recorded; {money(overview.unrecordedPaise)} has no active receipt.</p><Link className={linkStyle} to="/live/sales">Continue in Sales</Link></li>
        </ul>
      </SectionCard>
    </div>}
    <SectionCard title="Booking balances" description={'All saved demo bookings: ' + money(overview.bookedPaise) + ' booked · ' + money(overview.verifiedPaise) + ' verified · ' + money(overview.outstandingPaise) + ' awaiting verification. Includes uninvoiced bookings; differs from issued receivables and Sales receipt capacity.'} action={<Badge>{Math.min(8, overview.bookingCount)} of {overview.bookingCount}</Badge>}>
      <p className="mb-4 text-xs text-muted">Up to eight bookings, ordered by value awaiting verification. {overview.verified} locally verified receipts across all bookings.</p>
      {overview.bookingCount ? <DataTable caption="Browser-demo booking balances in INR" rows={overview.bookings.slice(0, 8)} columns={columns} rowKey={(row) => row.id} /> : <p className="text-sm text-muted">No saved booking balances.</p>}
    </SectionCard>
    <SectionCard title="Recent activity" description="The latest eight saved workflow events for this organization, newest first.">
      {overview.recentActivity.length ? <ol className="divide-y divide-line">
        {overview.recentActivity.map((event) => <li key={event.id} className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1 basis-64 space-y-2"><p className="text-sm font-medium">{auditLabels[event.action]} · {money(event.amountPaise)}</p><p className="break-words text-sm text-ink-soft">{event.bookingTitle} · {event.bookingReference}{event.paymentReference && ' · ' + event.paymentReference}</p><p className="text-xs text-muted"><ActorLabel actor={event.by} /> · <time dateTime={event.at}>{formatWorkflowTime(event.at)}</time></p>{event.reason && <p className="whitespace-pre-wrap break-words text-sm text-ink-soft">{event.reason}</p>}{event.legacy && <p className="text-xs text-muted">From saved records; actor name and role were not recorded.</p>}</div>
          <div className="flex flex-wrap items-center gap-3">{event.paymentStatus && <div className="space-y-1"><p className="text-xs text-muted">Current status</p><PaymentStatusBadge status={event.paymentStatus} /></div>}<Link className={linkStyle} to={activityDrilldown(event)} aria-label={'Inspect ' + auditLabels[event.action].toLowerCase() + ' for ' + (event.paymentReference ?? event.bookingReference)}>{event.paymentId && event.paymentStatus !== 'recorded' ? 'View payment' : 'View booking'}</Link></div>
        </li>)}
      </ol> : <DataState kind="empty" title="No workflow activity" description="Booking creation, receipts, submissions and Accounts decisions will appear here." />}
    </SectionCard>
  </div>
}

export function LiveCeoDashboard() {
  const { identity } = useLiveSession()
  useEffect(() => {
    if (window.location.hash === '#ceo-action-center') {
      const target = document.getElementById('ceo-action-center')
      const details = target?.closest('details')
      if (details) details.open = true
      target?.scrollIntoView()
      return
    }
    document.getElementById('main')?.scrollTo(0, 0)
  }, [])
  if (!identity || identity.role !== 'ceo') return null
  return <PageFrame title="CEO Command Centre" description="Track bookings, payment reviews and balances for your organization." width="full" showStageNote={false} eyebrow={<><span>{identity.organization.name}</span><span aria-hidden="true">/</span><span>CEO workspace</span></>}>
    <div className="space-y-6">
      <CeoCrmSummary />
      <CeoDigestCard />
      <ActionCenter collapsible />
      <section aria-labelledby="browser-workflow-title" className="space-y-5">
        <div className="flex flex-wrap items-center gap-3"><h2 id="browser-workflow-title" className="text-base font-semibold">Sales → Accounts overview</h2><Badge tone="attention">Browser-only demo</Badge></div>
        <DemoWorkflowNotice />
        <WorkflowOverview />
      </section>
      <SectionCard title="Analytics coverage" description="A connected CRM count and a local financial summary have different sources and must not be combined." action={<Badge>ANALYTICS · BLOCKED</Badge>}>
        <ul className="space-y-3 text-sm"><li><strong>LIVE:</strong> customer/prospect totals and current prospect-status distribution from Django.</li><li><strong>DEMO:</strong> dated booking/verified-collection activity, current invoice receivables, Sales/Accounts workload and workflow history saved in this browser.</li><li><strong>ANALYTICS — BLOCKED:</strong> no supported analytics API is registered. Revenue, profit, comparable-period growth, reconciliations and projections are unavailable.</li><li><strong>BLOCKED:</strong> employee targets, department financial performance, Operations fulfilment and Admin staffing summaries need authoritative APIs.</li></ul>
        <Link to="/dashboard" className="mt-4 inline-flex min-h-11 items-center rounded-sm text-sm font-medium underline underline-offset-4">Open separate SunRaj sample dashboard</Link>
      </SectionCard>
    </div>
  </PageFrame>
}
