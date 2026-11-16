import { useState } from 'react'
import { Link } from 'react-router'
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart.tsx'
import { SelectField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import type { Identity } from '@/features/auth/live/types.ts'
import { todayDate } from '@/features/sales/workflow/model.ts'
import type { DemoSalesData } from '@/features/sales/workflow/types.ts'
import { formatCurrency, formatNumber } from '@/lib/format.ts'
import { canAccessModule } from '@/features/auth/live/moduleAccess.ts'
import { ceoPeriodLabels, resolveCeoPeriod, selectCeoPerformance, type CeoPeriodValues } from './ceoPerformance.ts'
import { canViewCeoWorkflow, selectCeoWorkflow } from './workflowOverview.ts'

const money = (paise: number | null) => formatCurrency(paise === null ? null : paise / 100, 'INR', 2)
const linkStyle = 'inline-flex min-h-11 items-center rounded-sm text-sm font-medium underline underline-offset-4'

export function CeoPerformance({ data, identity }: { data: DemoSalesData; identity: Identity }) {
  const [selection, setSelection] = useState<CeoPeriodValues>({ period: 'all', from: todayDate(), to: todayDate() })
  const [metric, setMetric] = useState<'bookedPaise' | 'collectedPaise' | 'bookings'>('collectedPaise')
  const { range, errors } = resolveCeoPeriod(selection, todayDate())
  if (!canViewCeoWorkflow(identity) || identity.organization.id !== data.organizationId) return null
  const current = selectCeoWorkflow(data, identity)!
  const performance = range ? selectCeoPerformance(data, identity, range, todayDate()) : null
  const currentFinance = performance ?? selectCeoPerformance(data, identity, { from: null, to: null }, todayDate())!
  return <div className="space-y-6">
    <SectionCard title="Financial performance" description="Period activity comes from this browser only. Revenue recognition and production financial analytics are unavailable." action={<Badge tone="attention">DEMO / BLOCKED</Badge>}>
      <div className="space-y-5">
        <div className="grid items-end gap-4 sm:grid-cols-3"><SelectField id="ceo-period" name="period" label="Demo activity period" value={selection.period} onChange={(event) => setSelection((previous) => ({ ...previous, period: event.target.value as CeoPeriodValues['period'] }))}>{Object.entries(ceoPeriodLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
          {selection.period === 'custom' && <><TextField id="ceo-from" name="from" label="From date" type="date" value={selection.from} error={errors.from} onChange={(event) => setSelection((previous) => ({ ...previous, from: event.target.value }))} /><TextField id="ceo-to" name="to" label="To date" type="date" value={selection.to} error={errors.to} onChange={(event) => setSelection((previous) => ({ ...previous, to: event.target.value }))} /></>}
        </div>
        {!performance ? <FormNotice kind="error">Choose a valid period before viewing activity totals. Missing results are not zero.</FormNotice> : <>
          <p role="status" className="text-xs leading-5 text-muted">{range?.from ? range.from + ' through ' + range.to : 'All saved dates'} · Booking activity uses booking dates; collections use verification dates in this device’s local time. Current receivables and workflow queues below are not period-filtered.</p>
          <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Source-labelled CEO financial KPIs">
            <MetricCard label="Revenue · BLOCKED" value="—" description="No revenue/cost API or approved recognition contract; booking value is not substituted." />
            <MetricCard label="Booked sales · DEMO" value={money(performance.bookedPaise)} description={formatNumber(performance.bookingCount) + ' bookings dated in the selected period; not recognized revenue'} />
            <MetricCard label="Verified collections · DEMO" value={money(performance.collectedPaise)} description={formatNumber(performance.collectionCount) + ' receipts verified during the selected period; not bank reconciliation'} />
            <MetricCard label="Issued receivables · DEMO" value={money(performance.receivables?.outstandingPaise ?? null)} description={performance.receivables ? 'Current, all issued invoices less verified booking-linked receipts; period filter does not apply' : 'Invoice-read access is required. No invoice balances are exposed.'} />
          </dl>
          <div className="space-y-5 rounded-md border border-line p-4"><div className="max-w-sm"><SelectField id="ceo-trend-metric" name="trendMetric" label="Monthly demo chart" value={metric} onChange={(event) => setMetric(event.target.value as typeof metric)}><option value="collectedPaise">Verified collections (INR)</option><option value="bookedPaise">Booked sales (INR)</option><option value="bookings">Booking count</option></SelectField></div>
            {(metric === 'collectedPaise' ? performance.collectionCount : performance.bookingCount) > 0 ? <HorizontalBarChart label={'Monthly browser-demo ' + (metric === 'collectedPaise' ? 'verified collections' : metric === 'bookedPaise' ? 'booked sales' : 'booking count')} data={performance.series.map((point) => ({ id: point.month, label: point.month, value: point[metric] }))} formatValue={metric === 'bookings' ? formatNumber : money} unitLabel={metric === 'bookings' ? 'bookings' : 'INR'} valueLabel={metric === 'bookings' ? 'Counts' : 'Amounts'} tone="positive" chronological /> : <DataState kind="empty" title={metric === 'collectedPaise' ? 'No verified collections in this period' : 'No bookings dated in this period'} description="Pending/rejected receipts never become collections; other activity types, periods and current balances may still contain records." />}
            <p className="text-xs leading-5 text-muted">{performance.totalMonths > 12 ? 'Showing the latest 12 of ' + performance.totalMonths + ' observed months; KPI totals cover the full selected period. ' : ''}Months without saved events are not interpolated. This chart is a local workflow summary, not Nihar’s analytics output or a forecast.</p>
          </div>
        </>}
      </div>
    </SectionCard>
    <SectionCard title="Department summaries" description="Current browser-demo workload by business function. These are not employee targets, department revenue or staff performance ratings.">
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <section className="min-w-0 space-y-3 rounded-md border border-line p-4" aria-label="Sales demo summary"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Sales</h3><Badge tone="attention">DEMO</Badge></div><p className="text-sm">{formatNumber(current.bookingCount)} bookings · {money(current.bookedPaise)} booked value</p><p className="text-xs leading-5 text-muted">{formatNumber(current.unsubmittedCount)} receipts not submitted · {money(current.unrecordedPaise)} without an active receipt. Live prospect/customer counts are in the separate Django panel.</p><Link className={linkStyle} to="/live/sales">Open Sales</Link></section>
        <section className="min-w-0 space-y-3 rounded-md border border-line p-4" aria-label="Accounts demo summary"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Accounts</h3><Badge tone="attention">DEMO</Badge></div><p className="text-sm">{formatNumber(current.pending)} payments awaiting review</p><p className="text-xs leading-5 text-muted">{currentFinance.invoiceCounts ? `${currentFinance.invoiceCounts.draft} draft invoices · ${currentFinance.invoiceCounts.prepared} awaiting issue · ${currentFinance.invoiceCounts.issued} issued` : 'Invoice summaries require invoice-read access.'}</p>{currentFinance.receivables && <p className="text-sm">{money(currentFinance.receivables.overduePaise)} current overdue receivables</p>}<div className="flex flex-wrap gap-4"><Link className={linkStyle} to="/live/finance?view=payments">Review payments</Link>{currentFinance.receivables && <Link className={linkStyle} to="/live/finance?view=receivables">Inspect receivables</Link>}{currentFinance.invoiceCounts && <Link className={linkStyle} to="/live/finance?view=invoices">Open invoices</Link>}</div></section>
        <section className="min-w-0 space-y-3 rounded-md border border-line p-4" aria-label="Operations summary unavailable"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Operations</h3><Badge>BLOCKED</Badge></div><p className="text-sm text-muted">No fulfilment or department-performance API is registered. Operational results are unavailable.</p>{canAccessModule(identity, '/operations') && <Link className={linkStyle} to="/live/operations">Open Operations workspace</Link>}</section>
        <section className="min-w-0 space-y-3 rounded-md border border-line p-4" aria-label="Administration summary unavailable"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Administration</h3><Badge>BLOCKED</Badge></div><p className="text-sm text-muted">User, employee and department reporting APIs are unavailable. Business roles do not establish organization ownership.</p>{canAccessModule(identity, '/settings') && <Link className={linkStyle} to="/live/settings">Open Admin workspace</Link>}</section>
      </div>
    </SectionCard>
  </div>
}
