import { bookingReference, paymentReference } from './model.ts'
import type { DemoSalesData, PaymentMethod, ReviewStatus } from './types.ts'

export type ReviewFilters = { status: ReviewStatus | 'all'; method: PaymentMethod | ''; search: string }
export function filterReviews(data: DemoSalesData, filters: ReviewFilters) {
  const needle = filters.search.trim().toLowerCase()
  const bookings = new Map(data.bookings.map((booking) => [booking.id, booking]))
  return data.payments.filter((payment) => {
    if (payment.status === 'recorded' || (filters.status !== 'all' && payment.status !== filters.status) || (filters.method && payment.method !== filters.method)) return false
    const booking = bookings.get(payment.bookingId)
    return !needle || [paymentReference(payment), payment.reference, booking?.customer ?? '', booking?.title ?? '', booking ? bookingReference(booking) : '']
      .some((value) => value.toLowerCase().includes(needle))
  })
}
export function reviewTotals(data: DemoSalesData) {
  const pending = data.payments.filter((payment) => payment.status === 'pending-accounts')
  const verified = data.payments.filter((payment) => payment.status === 'verified')
  const rejected = data.payments.filter((payment) => payment.status === 'rejected')
  return { pending: pending.length, verified: verified.length, rejected: rejected.length,
    verifiedPaise: verified.reduce((sum, payment) => sum + payment.amountPaise, 0) }
}
export function formatWorkflowTime(value: string) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}
