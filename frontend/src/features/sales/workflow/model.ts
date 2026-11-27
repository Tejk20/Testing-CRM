import type { Identity } from '../../auth/live/types.ts'
import { isUuid } from '../../records/service.ts'
import { hasPermission } from '../../auth/live/session.ts'
import { canAccessModule } from '../../auth/live/moduleAccess.ts'
import type { FieldErrors } from '../../../lib/forms/validation.ts'
import type { BookingStatus, BookingValues, DemoBooking, DemoPayment, PaymentStatus, PaymentValues, VerificationValues } from './types.ts'

export const MAX_AMOUNT_PAISE = 99_999_999_999
export const paymentLabels = { cash: 'Cash', upi: 'UPI', online: 'Online' } as const
export const bookingPaymentLabels = {
  unpaid: 'Awaiting payment',
  partial: 'Partially paid',
  paid: 'Paid in full',
}

export const bookingStatusLabels: Record<BookingStatus, string> = {
  'awaiting-payment': 'Awaiting payment', 'payment-recorded': 'Payment recorded', 'pending-accounts': 'Pending Accounts',
  verified: 'Verified', 'partially-verified': 'Partially verified', 'payment-rejected': 'Payment rejected',
}
export const paymentStatusLabels: Record<PaymentStatus, string> = {
  recorded: 'Recorded · not submitted', 'pending-accounts': 'Pending Accounts', verified: 'Verified', rejected: 'Rejected',
}
export const paymentReference = (payment: DemoPayment) => 'PAY-' + payment.id.replaceAll('-', '').slice(0, 12).toUpperCase()
export function parseAmount(value: string): number | null {
  const text = value.trim()
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null
  const [whole = '', decimals = ''] = text.split('.')
  const amount = Number(whole) * 100 + Number(decimals.padEnd(2, '0'))
  return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT_PAISE ? amount : null
}
export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}
export function todayDate(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
export const normalizeReference = (value: string) => value.replace(/\s/g, '').toLowerCase()
export const bookingReference = (booking: DemoBooking) => 'DEMO-' + booking.id.replaceAll('-', '').slice(0, 12).toUpperCase()

export function workflowAccess(identity: Identity) {
  const sales = canAccessModule(identity, '/sales') && hasPermission(identity, 'deals', 'read')
  const accounts = canAccessModule(identity, '/finance') && hasPermission(identity, 'payments', 'read')
  return {
    sales,
    create: sales && hasPermission(identity, 'deals', 'create'),
    record: sales && hasPermission(identity, 'deals', 'update'),
    submit: sales && hasPermission(identity, 'deals', 'update'),
    accounts,
    verify: accounts && identity.role !== 'sales' && hasPermission(identity, 'approvals', 'approve'),
  }
}
export function bookingSummary(booking: DemoBooking, payments: readonly DemoPayment[]) {
  const linked = payments.filter((payment) => payment.bookingId === booking.id)
  const recordedPaise = linked.filter((payment) => payment.status !== 'rejected').reduce((sum, payment) => sum + payment.amountPaise, 0)
  const verified = linked.filter((payment) => payment.status === 'verified')
  const rejected = linked.filter((payment) => payment.status === 'rejected')
  const verifiedPaise = verified.reduce((sum, payment) => sum + payment.amountPaise, 0)
  const pending = linked.filter((payment) => payment.status === 'pending-accounts')
  const unsubmitted = linked.filter((payment) => payment.status === 'recorded')
  const status: BookingStatus = pending.length ? 'pending-accounts' : unsubmitted.length ? 'payment-recorded'
    : verifiedPaise === booking.amountPaise ? 'verified' : rejected.length ? 'payment-rejected'
      : verified.length ? 'partially-verified' : 'awaiting-payment'
  const remainingPaise = booking.amountPaise - recordedPaise
  const paymentStatus: keyof typeof bookingPaymentLabels = remainingPaise === 0 ? 'paid' : recordedPaise > 0 ? 'partial' : 'unpaid'
  return { status, paymentStatus, linked, pending, unsubmitted, verified, rejected, verifiedPaise, recordedPaise, remainingPaise }
}
export function verificationBlock(identity: Identity, payment: DemoPayment): string | null {
  if (!workflowAccess(identity).verify) return 'Verification requires payment-read and approval permissions. Sales users cannot verify payments.'
  if (payment.status === 'recorded') return 'This receipt must be submitted to Accounts before a decision can be made.'
  if (payment.status !== 'pending-accounts') return 'Completed decisions cannot be changed.'
  if (payment.createdBy === identity.user.id || payment.submittedBy === identity.user.id) return 'A different authorized user must review this receipt. You recorded or submitted it.'
  return null
}
export function validateVerification(values: VerificationValues): FieldErrors<VerificationValues> {
  const errors: FieldErrors<VerificationValues> = {}
  if (!['verified', 'rejected'].includes(values.outcome)) errors.outcome = 'Choose an approval or rejection.'
  if (values.outcome === 'rejected' && !values.reason.trim()) errors.reason = 'Enter a rejection reason.'
  else if (values.reason.trim().length > 2000) errors.reason = 'Use 2,000 characters or fewer.'
  return errors
}
export function validateBooking(values: BookingValues): FieldErrors<BookingValues> {
  const errors: FieldErrors<BookingValues> = {}
  if (values.prospectId != null && !isUuid(values.prospectId)) errors.prospectId = 'Choose a valid live prospect.'
  if (values.prospectId && values.confirmed !== true) errors.confirmed = 'Confirm the booking before saving it.'
  if (values.customerId != null && !isUuid(values.customerId)) errors.customerId = 'Choose a valid customer identifier.'
  if (!values.customer.trim()) errors.customer = 'Enter a customer name.'
  else if (values.customer.trim().length > 200) errors.customer = 'Use 200 characters or fewer.'
  if (!values.title.trim()) errors.title = 'Enter a booking title or service.'
  else if (values.title.trim().length > 200) errors.title = 'Use 200 characters or fewer.'
  if (parseAmount(values.amount) === null) errors.amount = 'Enter a positive INR amount, up to 999,999,999.99, with at most 2 decimals.'
  if (!validDate(values.date)) errors.date = 'Choose a valid booking date.'
  if (values.notes.trim().length > 2000) errors.notes = 'Use 2,000 characters or fewer.'
  return errors
}
export function validatePayment(values: PaymentValues, bookings: readonly DemoBooking[], payments: readonly DemoPayment[], today = todayDate()): FieldErrors<PaymentValues> {
  const errors: FieldErrors<PaymentValues> = {}
  const booking = bookings.find((item) => item.id === values.bookingId)
  if (!booking) errors.bookingId = 'Choose a booking in this organization.'
  else if (booking.prospectId && !booking.customerId) errors.bookingId = 'Link the confirmed booking to a live customer before recording payment.'
  const amount = parseAmount(values.amount)
  if (amount === null) errors.amount = 'Enter a positive INR amount with at most 2 decimals.'
  else if (booking && amount > bookingSummary(booking, payments).remainingPaise) errors.amount = 'The amount exceeds the booking’s remaining balance.'
  if (!['cash', 'upi', 'online'].includes(values.method)) errors.method = 'Choose Cash, UPI or Online.'
  if (!validDate(values.date)) errors.date = 'Choose a valid payment date.'
  else if (values.date > today) errors.date = 'The payment date cannot be in the future.'
  if (values.method === 'upi' || values.method === 'online') {
    if (!values.reference.trim()) errors.reference = 'Enter the digital transaction reference.'
    else if (values.reference.trim().length > 120) errors.reference = 'Use 120 characters or fewer.'
    else if (payments.some((item) => item.method !== 'cash' && normalizeReference(item.reference) === normalizeReference(values.reference))) errors.reference = 'This transaction reference is already recorded in this organization.'
  }
  if (values.notes.trim().length > 2000) errors.notes = 'Use 2,000 characters or fewer.'
  if (!Object.keys(errors).length && payments.some((item) => item.bookingId === values.bookingId && item.amountPaise === amount
    && item.method === values.method && item.date === values.date && item.notes === values.notes.trim()
    && (item.method === 'cash' || normalizeReference(item.reference) === normalizeReference(values.reference)))) {
    errors.amount = 'An identical payment is already recorded. Use distinct notes for a separate cash receipt.'
  }
  return errors
}
