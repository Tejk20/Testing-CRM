import type { Identity } from '../../auth/live/types.ts'
import type { AuditAction, DemoActor, DemoAuditEvent, DemoSalesData, PaymentStatus } from './types.ts'

export const auditLabels: Record<AuditAction, string> = {
  'booking-created': 'Booking created', 'payment-recorded': 'Payment recorded', 'payment-submitted': 'Submitted to Accounts',
  'payment-verified': 'Payment approved', 'payment-rejected': 'Payment rejected',
}
export const actorSnapshot = (identity: Identity): DemoActor => ({
  id: identity.user.id, name: identity.user.full_name.trim() || null, role: identity.role,
})
export function makeAudit(action: AuditAction, bookingId: string, paymentId: string | null, at: string, by: DemoActor, reason: string | null = null, legacy = false): DemoAuditEvent {
  const transitions: Record<AuditAction, [PaymentStatus | null, PaymentStatus | null]> = {
    'booking-created': [null, null], 'payment-recorded': [null, 'recorded'],
    'payment-submitted': ['recorded', 'pending-accounts'],
    'payment-verified': ['pending-accounts', 'verified'], 'payment-rejected': ['pending-accounts', 'rejected'],
  }
  const [from, to] = transitions[action]
  return { id: 'audit:' + (paymentId ?? bookingId) + ':' + action, bookingId, paymentId, action, at, by, from, to, reason, legacy }
}

/** Reconstruct only facts that Phase 2 stored. Names/roles are deliberately unknown. */
export function expectedAudit(data: Pick<DemoSalesData, 'bookings' | 'payments'>): DemoAuditEvent[] {
  const legacyActor = (id: string): DemoActor => ({ id, name: null, role: null })
  const events = data.bookings.map((booking) => makeAudit('booking-created', booking.id, null, booking.createdAt, legacyActor(booking.createdBy), null, true))
  for (const payment of data.payments) {
    events.push(makeAudit('payment-recorded', payment.bookingId, payment.id, payment.createdAt, legacyActor(payment.createdBy), null, true))
    if (payment.submittedAt && payment.submittedBy) events.push(makeAudit('payment-submitted', payment.bookingId, payment.id, payment.submittedAt, legacyActor(payment.submittedBy), null, true))
    if (payment.decision) events.push(makeAudit(payment.status === 'verified' ? 'payment-verified' : 'payment-rejected', payment.bookingId, payment.id, payment.decision.at, payment.decision.by, payment.decision.reason))
  }
  return events
}
