import { formatCurrency, formatPercent } from '../../lib/format.ts'
import type { DashboardInsight, DashboardTotals, VerticalPerformance, VerticalSort } from './types.ts'

function sumComplete(values: (number | null)[], money = false): number | null {
  if (values.length === 0) return null
  let total = 0
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) return null
    total += money ? Math.round(value * 100) : value
  }
  return money ? total / 100 : total
}

/** Demo calculations mirror app.py's totals; missing coverage is never shown as zero. */
export function calculateTotals(rows: readonly VerticalPerformance[]): DashboardTotals {
  const sales = sumComplete(rows.map((row) => row.sales), true)
  const profit = sumComplete(rows.map((row) => row.profit), true)
  const transactions = sumComplete(rows.map((row) => row.transactions))
  return {
    sales,
    profit,
    transactions,
    marginPercent: sales !== null && profit !== null && sales !== 0 ? profit / sales * 100 : null,
  }
}

/** Deterministic observations only. Production analytical outputs replace these in the service. */
export function buildInsights(rows: readonly VerticalPerformance[]): DashboardInsight[] {
  const insights: DashboardInsight[] = []
  const topSales = [...rows].filter((row) => row.sales !== null).sort((a, b) => (b.sales ?? 0) - (a.sales ?? 0))[0]
  const topProfit = [...rows].filter((row) => row.profit !== null).sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0))[0]
  const lowestMargin = [...rows].filter((row) => row.reportedMarginPercent !== null).sort((a, b) => (a.reportedMarginPercent ?? 0) - (b.reportedMarginPercent ?? 0))[0]

  if (topSales) insights.push({
    id: 'sales', title: rows.length > 1 ? 'Sales concentration' : 'Reported sales',
    body: `${topSales.name} reports ${formatCurrency(topSales.sales)} in sales${rows.length > 1 ? ', the largest amount in this view' : ''}. Review its sales drivers and reporting scope.`,
  })
  if (topProfit) insights.push({
    id: 'profit', title: rows.length > 1 ? 'Profit contribution' : 'Reported profit',
    body: `${topProfit.name} reports ${formatCurrency(topProfit.profit)} in profit${rows.length > 1 ? ', the largest contribution in this view' : ''}. Consider margin and transaction volume together.`,
  })
  if (lowestMargin) insights.push({
    id: 'margin', title: 'Margin review',
    body: `${lowestMargin.name} has ${rows.length > 1 ? 'the lowest reported margin in this view at' : 'a reported margin of'} ${formatPercent(lowestMargin.reportedMarginPercent)}. Verify source costs and calculations before acting.`,
  })
  return insights
}

export function sortVerticals(rows: readonly VerticalPerformance[], sort: VerticalSort): VerticalPerformance[] {
  return [...rows].sort((a, b) => {
    const left = a[sort.key]
    const right = b[sort.key]
    // Missing values stay last in either direction.
    if (left === null) return right === null ? 0 : 1
    if (right === null) return -1
    const comparison = typeof left === 'string' && typeof right === 'string'
      ? left.localeCompare(right)
      : Number(left) - Number(right)
    return sort.direction === 'ascending' ? comparison : -comparison
  })
}
