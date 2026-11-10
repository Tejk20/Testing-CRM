import type { Identity } from '../../auth/live/types.ts'
import { bookingReference, bookingSummary, paymentReference, workflowAccess } from '../../sales/workflow/model.ts'
import { reviewTotals } from '../../sales/workflow/reviews.ts'
import type { DemoAuditEvent, DemoPayment, DemoSalesData, PaymentStatus, ReviewStatus } from '../../sales/workflow/types.ts'

/** Read-only local projection, not an analytics API contract or authorization boundary. */
export function canViewCeoWorkflow(identity: Identity | null): boolean {
  if (!identity || identity.role !== 'ceo') return false
  const access = workflowAccess(identity)
  return access.sales && access.accounts
}

export function selectCeoWorkflow(data: DemoSalesData | null, identity: Identity | null) {
  if (!data || !identity || !canViewCeoWorkflow(identity) || data.organizationId !== identity.organization.id) return null
  const reviews = reviewTotals(data)
  const sums: Record<PaymentStatus, number> = { recorded: 0, 'pending-accounts': 0, verified: 0, rejected: 0 }
  const payments = new Map(data.payments.map((payment) => [payment.id, payment]))
  const paymentsByBooking = new Map<string, DemoPayment[]>()
  for (const payment of data.payments) {
    sums[payment.status] += payment.amountPaise
    const linked = paymentsByBooking.get(payment.bookingId) ?? []
    linked.push(payment)
    paymentsByBooking.set(payment.bookingId, linked)
  }
  const bookings = data.bookings.map((booking) => {
    const summary = bookingSummary(booking, paymentsByBooking.get(booking.id) ?? [])
    return { id: booking.id, reference: bookingReference(booking), title: booking.title, customer: booking.customer,
      status: summary.status, amountPaise: booking.amountPaise, verifiedPaise: summary.verifiedPaise,
      outstandingPaise: booking.amountPaise - summary.verifiedPaise, unrecordedPaise: summary.remainingPaise }
  })
  const bookingMap = new Map(bookings.map((booking) => [booking.id, booking]))
  const bookedPaise = bookings.reduce((sum, booking) => sum + booking.amountPaise, 0)
  const unrecordedPaise = bookings.reduce((sum, booking) => sum + booking.unrecordedPaise, 0)
  const recentActivity = data.audit.map((event, index) => ({ event, index }))
    .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at) || b.index - a.index)
    .slice(0, 8).map(({ event }) => {
      const booking = bookingMap.get(event.bookingId)!
      const payment = event.paymentId ? payments.get(event.paymentId) : undefined
      return { ...event, by: { ...event.by }, bookingTitle: booking.title, bookingReference: booking.reference,
        amountPaise: payment?.amountPaise ?? booking.amountPaise, paymentStatus: payment?.status ?? null,
        paymentReference: payment ? paymentReference(payment) : null }
    })
  return {
    bookingCount: bookings.length, bookedPaise,
    submittedCount: reviews.pending + reviews.verified + reviews.rejected,
    unsubmittedCount: data.payments.length - reviews.pending - reviews.verified - reviews.rejected,
    ...reviews, amounts: sums, outstandingPaise: bookedPaise - reviews.verifiedPaise, unrecordedPaise,
    bookings: [...bookings].sort((a, b) => b.outstandingPaise - a.outstandingPaise), recentActivity,
  }
}

export const bookingDrilldown = (id: string) => '/live/sales?' + new URLSearchParams({ booking: id })
export const paymentDrilldown = (id: string, status: ReviewStatus) => '/live/finance?' + new URLSearchParams({ payment: id, status })
export function activityDrilldown(event: Pick<DemoAuditEvent, 'bookingId' | 'paymentId'> & { paymentStatus: PaymentStatus | null }) {
  return event.paymentId && event.paymentStatus && event.paymentStatus !== 'recorded'
    ? paymentDrilldown(event.paymentId, event.paymentStatus) : bookingDrilldown(event.bookingId)
}
