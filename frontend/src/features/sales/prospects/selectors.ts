import type { Identity } from '../../auth/live/types.ts'
import { hasPermission } from '../../auth/live/session.ts'
import type { DemoSalesData } from '../workflow/types.ts'
import { bookingSummary, workflowAccess } from '../workflow/model.ts'

export function filterProspectPage<Row extends { id: string; name: string; email: string; phone: string; source?: string }>(rows: readonly Row[], search: string): Row[] {
  const needle = search.trim().toLowerCase()
  return rows.filter((row) => !needle || [row.id, row.name, row.email, row.phone, row.source ?? ''].some((value) => value.toLowerCase().includes(needle)))
}
export function customerTransactions(data: DemoSalesData | null, identity: Identity | null, customerId: string) {
  if (!data || !identity || data.organizationId !== identity.organization.id || !hasPermission(identity, 'customers', 'read') || !workflowAccess(identity).sales) return null
  const bookings = data.bookings.filter((booking) => booking.customerId === customerId), ids = new Set(bookings.map((booking) => booking.id))
  const payments = data.payments.filter((payment) => ids.has(payment.bookingId))
  return { bookings, payments, outstandingPaise: bookings.reduce((sum, booking) => sum + booking.amountPaise - bookingSummary(booking, payments).verifiedPaise, 0) }
}
