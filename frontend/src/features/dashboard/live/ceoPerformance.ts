import type { Identity } from '../../auth/live/types.ts'
import { selectReceivables } from '../../finance/invoices/model.ts'
import type { InvoiceStatus } from '../../finance/invoices/types.ts'
import { todayDate, validDate } from '../../sales/workflow/model.ts'
import type { DemoSalesData } from '../../sales/workflow/types.ts'
import { canViewCeoWorkflow } from './workflowOverview.ts'

export type CeoPeriod = 'all' | 'this-month' | 'last-month' | '90-days' | 'custom'
export type CeoDateRange = { from: string | null; to: string | null }
export type CeoPeriodValues = { period: CeoPeriod; from: string; to: string }
export const ceoPeriodLabels: Record<CeoPeriod, string> = { all: 'All saved dates', 'this-month': 'This month to date', 'last-month': 'Last calendar month', '90-days': 'Last 90 days', custom: 'Custom dates' }
const shiftDays = (date: string, delta: number) => { const value = new Date(date + 'T12:00:00Z'); value.setUTCDate(value.getUTCDate() + delta); return value.toISOString().slice(0, 10) }
export function resolveCeoPeriod(values: CeoPeriodValues, today: string) {
  const errors: Partial<Record<keyof CeoPeriodValues, string>> = {}
  if (!validDate(today) || !Object.hasOwn(ceoPeriodLabels, values.period)) return { range: null, errors: { period: 'Choose a supported period.' } }
  if (values.period === 'all') return { range: { from: null, to: null }, errors }
  const first = today.slice(0, 7) + '-01'
  if (values.period === 'this-month') return { range: { from: first, to: today }, errors }
  if (values.period === 'last-month') { const to = shiftDays(first, -1); return { range: { from: to.slice(0, 7) + '-01', to }, errors } }
  if (values.period === '90-days') return { range: { from: shiftDays(today, -89), to: today }, errors }
  if (!validDate(values.from)) errors.from = 'Choose a valid start date.'
  if (!validDate(values.to)) errors.to = 'Choose a valid end date.'
  else if (validDate(values.from) && values.to < values.from) errors.to = 'The end date must be on or after the start date.'
  return { range: Object.keys(errors).length ? null : { from: values.from, to: values.to }, errors }
}
const inRange = (date: string, range: CeoDateRange) => (!range.from || date >= range.from) && (!range.to || date <= range.to)

/** Read-only browser projection. Period activity and current invoice balances deliberately have different date bases. */
export function selectCeoPerformance(data: DemoSalesData | null, identity: Identity | null, range: CeoDateRange, today: string) {
  if (!data || !identity || !canViewCeoWorkflow(identity) || data.organizationId !== identity.organization.id || !validDate(today)) return null
  if ((range.from === null) !== (range.to === null) || (range.from !== null && (!validDate(range.from) || !validDate(range.to!) || range.from > range.to!))) return null
  const bookings = data.bookings.filter((booking) => inRange(booking.date, range))
  const collections = data.payments.filter((payment) => payment.status === 'verified' && payment.decision && inRange(todayDate(new Date(payment.decision.at)), range))
  const months = new Map<string, { month: string; bookedPaise: number; collectedPaise: number; bookings: number }>()
  const month = (key: string) => { if (!months.has(key)) months.set(key, { month: key, bookedPaise: 0, collectedPaise: 0, bookings: 0 }); return months.get(key)! }
  for (const booking of bookings) { const point = month(booking.date.slice(0, 7)); point.bookedPaise += booking.amountPaise; point.bookings++ }
  for (const payment of collections) month(todayDate(new Date(payment.decision!.at)).slice(0, 7)).collectedPaise += payment.amountPaise
  const receivables = selectReceivables(data, identity, today)
  const invoiceCounts: Record<InvoiceStatus, number> | null = receivables ? { draft: 0, prepared: 0, issued: 0, cancelled: 0 } : null
  if (invoiceCounts) for (const invoice of data.invoices) invoiceCounts[invoice.status]++
  return { source: 'demo' as const, range: { ...range }, bookingCount: bookings.length,
    bookedPaise: bookings.reduce((total, booking) => total + booking.amountPaise, 0),
    collectionCount: collections.length, collectedPaise: collections.reduce((total, payment) => total + payment.amountPaise, 0),
    receivables: receivables ? { issuedPaise: receivables.issuedPaise, verifiedPaise: receivables.verifiedPaise, outstandingPaise: receivables.outstandingPaise, overduePaise: receivables.overduePaise } : null,
    invoiceCounts, totalMonths: months.size, series: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-12) }
}
