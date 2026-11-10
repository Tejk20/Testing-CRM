import type { Identity } from '../../auth/live/types.ts'

export type PaymentMethod = 'cash' | 'upi' | 'online'
export type PaymentStatus = 'recorded' | 'pending-accounts' | 'verified' | 'rejected'
export type ReviewStatus = 'pending-accounts' | 'verified' | 'rejected'
export type BookingStatus = 'awaiting-payment' | 'payment-recorded' | 'pending-accounts' | 'verified' | 'partially-verified' | 'payment-rejected'
export type DemoActor = { id: string; name: string | null; role: Identity['role'] | null }
export type VerificationValues = { outcome: 'verified' | 'rejected'; reason: string }
export type VerificationDecision = VerificationValues & { at: string; by: DemoActor }
export type AuditAction = 'booking-created' | 'payment-recorded' | 'payment-submitted' | 'payment-verified' | 'payment-rejected'
export type DemoAuditEvent = {
  id: string
  bookingId: string
  paymentId: string | null
  action: AuditAction
  at: string
  by: DemoActor
  from: PaymentStatus | null
  to: PaymentStatus | null
  reason: string | null
  legacy: boolean
}
export type BookingValues = { customer: string; title: string; amount: string; date: string; notes: string }
export type PaymentValues = { bookingId: string; amount: string; method: string; date: string; reference: string; notes: string }

export type DemoBooking = {
  id: string
  customer: string
  title: string
  amountPaise: number
  date: string
  notes: string
  createdAt: string
  createdBy: string
}
export type DemoPayment = {
  id: string
  bookingId: string
  amountPaise: number
  method: PaymentMethod
  date: string
  reference: string
  notes: string
  createdAt: string
  createdBy: string
  status: PaymentStatus
  submittedAt: string | null
  submittedBy: string | null
  decision: VerificationDecision | null
}
export type DemoSalesData = {
  version: 2
  organizationId: string
  bookings: DemoBooking[]
  payments: DemoPayment[]
  audit: DemoAuditEvent[]
}
export type DemoSalesSnapshot = {
  data: DemoSalesData | null
  error: string | null
}
