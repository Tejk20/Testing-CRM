import { useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { demoWorkspace, type WorkspaceScope } from '@/config/workspace.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/format.ts'
import { sortVerticals } from './model.ts'
import { mockDashboardService } from './services/mockDashboardService.ts'
import type { CeoDashboardService, VerticalPerformance, VerticalSort, VerticalSortKey } from './types.ts'
import { useCeoDashboard } from './useCeoDashboard.ts'

type DashboardPageProps = {
  /** Replace with a backend adapter once its contract is agreed. No endpoint is assumed. */
  service?: CeoDashboardService
  scope?: WorkspaceScope
}

export function DashboardPage({ service = mockDashboardService, scope = demoWorkspace.scope }: DashboardPageProps) {
  const [verticalId, setVerticalId] = useState<string | null>(null)
  const [sort, setSort] = useState<VerticalSort>({ key: 'sales', direction: 'descending' })
  const { data, status, error, retry } = useCeoDashboard(service, scope, verticalId)
  const currency = data?.currency ?? 'INR'
  const isDemo = data?.source.kind === 'demo'
  const companyName = data?.workspace.companyName ?? (
    scope.companyId === demoWorkspace.scope.companyId && scope.workspaceId === demoWorkspace.scope.workspaceId
      ? demoWorkspace.companyName : 'Company workspace'
  )

  function changeSort(key: VerticalSortKey) {
    setSort((previous) => ({
      key,
      direction: previous.key === key
        ? previous.direction === 'ascending' ? 'descending' : 'ascending'
        : key === 'name' ? 'ascending' : 'descending',
    }))
  }

  function column(key: VerticalSortKey, label: string, render: (row: VerticalPerformance) => ReactNode, align: 'left' | 'right' = 'right'): TableColumn<VerticalPerformance> {
    return { id: key, label, render, align, onSort: () => changeSort(key), sortDirection: sort.key === key ? sort.direction : undefined }
  }

  const columns: TableColumn<VerticalPerformance>[] = [
    column('name', 'Business vertical', (row) => <span className="font-medium">{row.name}</span>, 'left'),
    column('transactions', 'Transactions', (row) => formatNumber(row.transactions)),
    column('sales', 'Sales', (row) => formatCurrency(row.sales, currency, 2)),
    column('profit', 'Profit', (row) => formatCurrency(row.profit, currency, 2)),
    column('reportedMarginPercent', 'Reported margin', (row) => formatPercent(row.reportedMarginPercent)),
  ]

  return (
    <PageFrame
      title="CEO Command Centre"
      description="A clear view of sales, profitability and transaction activity across your business."
      width="full"
      showStageNote={false}
      eyebrow={<><span className="font-medium text-ink-soft">{companyName}</span><span aria-hidden="true">/</span><span>CEO workspace</span>{isDemo && <Badge tone="attention">Demo</Badge>}</>}
    >
      <div className="space-y-6">
        {data && (
          <div className="flex items-start gap-3 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-sm leading-6">
            <Info size={17} aria-hidden="true" className="mt-1 shrink-0 text-ink-soft" />
            <p>{isDemo
              ? <><span className="font-semibold">Illustrative demo data.</span> No workbook is connected. These sample figures are not verified business results.</>
              : <><span className="font-semibold">{data.source.label}.</span> Validation status: {data.source.validation}.</>}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4 rounded-lg border border-line bg-paper px-5 py-4">
          <div>
            <p className="text-xs text-muted">Reporting period</p>
            <p className="mt-1 text-sm font-medium">{data?.period.label ?? (status === 'error' ? 'Unavailable' : 'Loading snapshot…')}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="dashboard-vertical" className="block text-xs text-muted">Business vertical</label>
              <select
                id="dashboard-vertical"
                value={verticalId ?? ''}
                onChange={(event) => setVerticalId(event.target.value || null)}
                disabled={!data || status === 'loading'}
                className="mt-1.5 w-full min-w-44 rounded-md border border-line bg-paper px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="">All verticals</option>
                {data?.verticalOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </div>
            {verticalId && <button type="button" onClick={() => setVerticalId(null)} className="rounded-md px-2 py-2 text-sm text-muted underline underline-offset-4 hover:text-ink">Reset filter</button>}
          </div>
        </div>

        <p role="status" className="sr-only">{status === 'loading' ? 'Loading dashboard.' : status === 'error' ? 'Dashboard could not be loaded.' : `${data?.verticals.length ?? 0} business vertical${data?.verticals.length === 1 ? '' : 's'} shown.`}</p>

        {status === 'error' ? (
          <DataState kind="error" title="Dashboard unavailable" description={error?.message ?? 'The requested snapshot could not be loaded.'} onRetry={error?.retryable ? retry : undefined} />
        ) : !data ? (
          <DataState kind="loading" title="Loading executive snapshot" description="Preparing the selected company's business performance." />
        ) : data.verticals.length === 0 ? (
          <DataState kind="empty" title="No performance data" description="No business verticals are available for this snapshot. Missing figures are not treated as zero." />
        ) : (
          <div aria-busy={status === 'loading'} className="space-y-6">
            {status === 'loading' && <p className="text-xs text-muted">Updating snapshot…</p>}
            <dl aria-label="Executive key performance indicators" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Total sales" value={formatCurrency(data.totals.sales, currency)} description="Sum of selected vertical sales" />
              <MetricCard label="Total profit" value={formatCurrency(data.totals.profit, currency)} description="Sum of selected vertical profit" />
              <MetricCard label="Transactions" value={formatNumber(data.totals.transactions)} description="Reported transaction counts" />
              <MetricCard label="Profit margin" value={formatPercent(data.totals.marginPercent)} description="Total profit ÷ total sales" />
            </dl>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <SectionCard title="Sales by business vertical" description="Compare reported sales across the current selection.">
                <HorizontalBarChart label="Sales by business vertical" data={data.verticals.map((row) => ({ id: row.id, label: row.name, value: row.sales }))} formatValue={(value) => formatCurrency(value, currency)} unitLabel={currency} />
              </SectionCard>
              <SectionCard title="Profit by business vertical" description="Compare profit contribution across the current selection.">
                <HorizontalBarChart label="Profit by business vertical" data={data.verticals.map((row) => ({ id: row.id, label: row.name, value: row.profit }))} formatValue={(value) => formatCurrency(value, currency)} tone="positive" unitLabel={currency} />
              </SectionCard>
            </div>

            <SectionCard title="Vertical performance" description="Source values for ticketing, holidays, visas and other income." action={<Badge>{data.verticals.length} vertical{data.verticals.length === 1 ? '' : 's'}</Badge>}>
              <p className="mb-3 text-xs text-muted sm:hidden">Scroll the table horizontally to see every column.</p>
              <DataTable caption={`${companyName} vertical performance, ${data.period.label}. Sales and profit in ${currency}.`} rows={sortVerticals(data.verticals, sort)} columns={columns} rowKey={(row) => row.id} />
              <p className="mt-3 text-xs leading-5 text-muted">Reported margins are source percentages. Overall margin uses total profit and sales. Headline amounts are rounded; the table retains two decimal places.</p>
            </SectionCard>

            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
              <SectionCard title="Management intelligence" description="Rule-based observations for review, not AI forecasts." action={<Badge>Rule-based</Badge>}>
                {data.insights.length ? (
                  <ul className="divide-y divide-line">
                    {data.insights.map((insight) => (
                      <li key={insight.id} className="py-4 first:pt-0 last:pb-0">
                        <h3 className="text-sm font-medium">{insight.title}</h3>
                        <p className="mt-1.5 text-sm leading-6 text-muted">{insight.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm leading-6 text-muted">No observations are available for this selection.</p>}
              </SectionCard>

              <SectionCard title="Reporting coverage" description="Know which business areas support this snapshot.">
                <ul className="divide-y divide-line">
                  {data.coverage.map((item) => (
                    <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-medium">{item.label}</h3>
                        <Badge tone={item.status === 'available' ? 'attention' : 'neutral'}>{item.status === 'available' ? isDemo ? 'Sample data' : 'Available' : item.status === 'not-run' ? 'Not run' : 'Not provided'}</Badge>
                      </div>
                      <p className="mt-1.5 text-xs leading-5 text-muted">{item.detail}</p>
                    </li>
                  ))}
                </ul>
                <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">Forecasting requires comparable historical periods.{isDemo && ' No projection or financial validation is claimed for this sample.'}</p>
              </SectionCard>
            </div>
          </div>
        )}
      </div>
    </PageFrame>
  )
}
