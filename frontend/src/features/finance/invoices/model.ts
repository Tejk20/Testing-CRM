import type { Identity } from '../../auth/live/types.ts'
import { hasPermission } from '../../auth/live/session.ts'
import { bookingReference, bookingSummary, validDate, workflowAccess } from '../../sales/workflow/model.ts'
import type { DemoBooking, DemoSalesData } from '../../sales/workflow/types.ts'
import type { FieldErrors } from '../../../lib/forms/validation.ts'
import type { DemoInvoice, InvoiceAction, InvoiceStatus, InvoiceTransition, InvoiceValues } from './types.ts'

export const invoiceLabels: Record<InvoiceStatus, string> = { draft: 'Draft', prepared: 'Awaiting issue', issued: 'Issued', cancelled: 'Cancelled' }
export const invoiceActionLabels: Record<InvoiceAction, string> = { created: 'Draft created', updated: 'Draft updated', prepared: 'Prepared for review', returned: 'Returned to draft', issued: 'Invoice issued', cancelled: 'Invoice cancelled' }
export const invoiceReference = (invoice: DemoInvoice) => 'INV-DEMO-' + invoice.id.replaceAll('-', '').slice(0, 12).toUpperCase()
export function invoiceAccess(identity: Identity) {
  const read = hasPermission(identity, 'invoices', 'read')
  const businessRole = identity.role === 'accounts' || identity.role === 'ceo'
  return { read, create: read && businessRole && hasPermission(identity, 'invoices', 'create'),
    edit: read && businessRole && hasPermission(identity, 'invoices', 'update'),
    issue: read && businessRole && hasPermission(identity, 'invoices', 'approve') && hasPermission(identity, 'approvals', 'approve') }
}
export function validateInvoice(values: InvoiceValues, bookings: readonly DemoBooking[]): FieldErrors<InvoiceValues> {
  const errors: FieldErrors<InvoiceValues> = {}
  if (!bookings.some((booking) => booking.id === values.bookingId)) errors.bookingId = 'Choose a booking in this organization.'
  if (!validDate(values.date)) errors.date = 'Choose a valid invoice date.'
  if (!validDate(values.dueDate)) errors.dueDate = 'Choose a valid due date.'
  else if (validDate(values.date) && values.dueDate < values.date) errors.dueDate = 'The due date cannot be before the invoice date.'
  if (values.notes.trim().length > 2000) errors.notes = 'Use 2,000 characters or fewer.'
  return errors
}
export function invoiceTransitionBlock(identity: Identity, invoice: DemoInvoice, action: InvoiceTransition): string | null {
  const access = invoiceAccess(identity)
  if (!(action === 'issued' ? access.issue : access.edit)) return 'Your current role does not allow this invoice action.'
  const allowed = action === 'prepared' ? invoice.status === 'draft' : action === 'issued' || action === 'returned' ? invoice.status === 'prepared' : invoice.status === 'draft' || invoice.status === 'prepared'
  if (!allowed) return 'This invoice status no longer allows that action. Issued and cancelled invoices are final.'
  if (action === 'issued' || action === 'returned') {
    const preparer = [...invoice.history].reverse().find((event) => event.action === 'prepared')?.by.id
    if (invoice.history[0]?.by.id === identity.user.id || preparer === identity.user.id) return 'A different authorized user must review this invoice. You created or prepared it.'
  }
  return null
}
export const invoiceCustomerKey = (booking: DemoBooking) => booking.customerId ? 'customer:' + booking.customerId : 'booking:' + booking.id

/** Issued invoice receivables use verified receipts only. No tax or revenue recognition is inferred. */
export function selectReceivables(data: DemoSalesData | null, identity: Identity | null, today: string) {
  if (!data || !identity || data.organizationId !== identity.organization.id || !invoiceAccess(identity).read || !workflowAccess(identity).accounts) return null
  const rows = data.bookings.map((booking) => {
    const invoice = data.invoices.find((item) => item.bookingId === booking.id && item.status !== 'cancelled')
    const summary = bookingSummary(booking, data.payments)
    const pendingPaise = summary.pending.reduce((sum, payment) => sum + payment.amountPaise, 0)
    const outstandingPaise = invoice?.status === 'issued' ? invoice.amountPaise - summary.verifiedPaise : null
    return { booking, invoice, verifiedPaise: summary.verifiedPaise, pendingPaise, outstandingPaise,
      overdue: outstandingPaise !== null && outstandingPaise > 0 && invoice!.dueDate < today,
      customerKey: invoiceCustomerKey(booking), reference: bookingReference(booking) }
  })
  const issued = rows.filter((row) => row.outstandingPaise !== null)
  return { rows, issuedPaise: issued.reduce((sum, row) => sum + row.invoice!.amountPaise, 0),
    verifiedPaise: issued.reduce((sum, row) => sum + row.verifiedPaise, 0),
    outstandingPaise: issued.reduce((sum, row) => sum + row.outstandingPaise!, 0),
    overduePaise: issued.filter((row) => row.overdue).reduce((sum, row) => sum + row.outstandingPaise!, 0) }
}
