import { useEffect } from 'react'
import { Link } from 'react-router'
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { LiveSalesRecords } from '@/features/sales/workspace/LiveSalesRecords.tsx'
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
    { id: 'outstanding', label: 'Outstanding (INR)', align: 'right', render: (row) => money(row.outstandingPaise) },
    { id: 'status', label: 'Booking status', render: (row) => <Badge tone={row.status === 'verified' ? 'positive' : row.status === 'payment-rejected' ? 'negative' : row.status === 'pending-accounts' ? 'attention' : 'neutral'}>{bookingStatusLabels[row.status]}</Badge> },
    { id: 'details', label: 'Details', render: (row) => <Link className={linkStyle} to={bookingDrilldown(row.id)} aria-label={'Open Sales booking ' + row.reference}>Open booking</Link> },
  ]
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs font-medium text-muted">All saved browser-demo records · INR · No reporting period filter</p><div className="flex flex-wrap gap-4"><Link className={linkStyle} to="/live/sales">Open Sales workspace</Link><Link className={linkStyle} to="/live/finance">Open Accounts workspace</Link></div></div>
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Browser-demo executive KPIs">
      <MetricCard label="Bookings" value={formatNumber(overview.bookingCount)} description="Local booking records in this organization" />
      <MetricCard label="Booked amount" value={money(overview.bookedPaise)} description="Booking values, not recognized revenue" />
      <MetricCard label="Submitted payments" value={formatNumber(overview.submittedCount)} description="Pending + verified + rejected receipts" />
      <MetricCard label="Pending Accounts" value={formatNumber(overview.pending)} description={money(overview.amounts['pending-accounts']) + ' awaiting review'} />
      <MetricCard label="Verified payments" value={formatNumber(overview.verified)} description="Receipts approved in the local demo" />
      <MetricCard label="Rejected payments" value={formatNumber(overview.rejected)} description={money(overview.amounts.rejected) + ' in retained receipt history'} />
      <MetricCard label="Verified amount" value={money(overview.verifiedPaise)} description="Demo-approved receipts, not live revenue" />
      <MetricCard label="Outstanding amount" value={money(overview.outstandingPaise)} description="Booked amount minus verified receipts" />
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
    <SectionCard title="Booking balances" description="Up to eight bookings, ordered by amount still awaiting verification. Outstanding is not the same as Sales’ remaining receipt balance." action={<Badge>{Math.min(8, overview.bookingCount)} of {overview.bookingCount}</Badge>}>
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
  useEffect(() => { document.getElementById('main')?.scrollTo(0, 0) }, [])
  if (!identity || identity.role !== 'ceo') return null
  return <PageFrame title="CEO Command Centre" description="Track bookings, payment reviews and balances for your organization." width="full" showStageNote={false} eyebrow={<><span>{identity.organization.name}</span><span aria-hidden="true">/</span><span>CEO workspace</span></>}>
    <div className="space-y-6">
      <LiveSalesRecords />
      <section aria-labelledby="browser-workflow-title" className="space-y-5">
        <div className="flex flex-wrap items-center gap-3"><h2 id="browser-workflow-title" className="text-base font-semibold">Sales → Accounts overview</h2><Badge tone="attention">Browser-only demo</Badge></div>
        <DemoWorkflowNotice />
        <WorkflowOverview />
      </section>
      <p className="text-xs leading-5 text-muted">Live financial analytics, reporting periods, recognized revenue and profit are not connected. This overview reads local workflow records only. The separate <Link to="/dashboard" className="rounded-sm font-medium underline underline-offset-4">SunRaj sample dashboard</Link> retains its illustrative Streamlit figures.</p>
    </div>
  </PageFrame>
}
