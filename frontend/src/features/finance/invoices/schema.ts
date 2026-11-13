import type { DemoBooking } from '../../sales/workflow/types.ts'
import { invoiceTransitionBlock, validateInvoice } from './model.ts'
import type { DemoInvoice, InvoiceEvent, InvoiceValues } from './types.ts'

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const sameValues = (first: InvoiceValues, second: InvoiceValues) => ['bookingId', 'date', 'dueDate', 'notes'].every((key) => first[key as keyof InvoiceValues] === second[key as keyof InvoiceValues])
function invalid(): never { throw new Error('Invalid saved demo invoices.') }

/** Validate the complete local lifecycle; never repair or discard an invalid invoice silently. */
export function decodeInvoices(value: unknown, bookings: readonly DemoBooking[], occupiedIds: Set<string>): DemoInvoice[] {
  if (!Array.isArray(value) || value.length > 10000) return invalid()
  const ids = new Set(occupiedIds)
  const activeBookings = new Set<string>()
  return value.map((item: unknown) => {
    if (!record(item) || !text(item.id, 128) || ids.has(String(item.id)) || !Array.isArray(item.history) || !item.history.length || item.history.length > 1000) return invalid()
    const booking = bookings.find((entry) => entry.id === item.bookingId)
    if (!booking || item.amountPaise !== booking.amountPaise) return invalid()
    let previous: InvoiceEvent | undefined
    const partial: DemoInvoice = { id: item.id as string, bookingId: booking.id, date: '', dueDate: '', notes: '', amountPaise: booking.amountPaise, status: 'draft', history: [] }
    for (const [index, entry] of item.history.entries()) {
      if (!record(entry) || entry.sequence !== index + 1 || !record(entry.values) || !record(entry.by)
        || !text(entry.by.id, 128) || !(entry.by.name === null || text(entry.by.name, 150)) || !['ceo', 'accounts'].includes(String(entry.by.role))
        || typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at)) || typeof entry.reason !== 'string' || entry.reason.length > 2000
        || !['bookingId', 'date', 'dueDate', 'notes'].every((field) => typeof (entry.values as Record<string, unknown>)[field] === 'string')) return invalid()
      const event = entry as InvoiceEvent
      if (event.values.bookingId !== booking.id || Object.keys(validateInvoice(event.values, bookings)).length) return invalid()
      if (!previous) {
        if (event.action !== 'created' || event.from !== null || event.to !== 'draft' || event.reason !== '') return invalid()
      } else {
        if (event.from !== previous.to || Date.parse(event.at) < Date.parse(previous.at)) return invalid()
        if (event.action === 'updated') {
          if (previous.to !== 'draft' || event.to !== 'draft' || event.reason !== '') return invalid()
        } else {
          if (!['prepared', 'issued', 'returned', 'cancelled'].includes(event.action) || !sameValues(event.values, previous.values)) return invalid()
          const identity = { role: event.by.role!, user: { id: event.by.id, email: '', full_name: '' }, organization: { id: '', name: '' }, permissions: ['*:*'] }
          if (invoiceTransitionBlock(identity, partial, event.action as 'prepared' | 'issued' | 'returned' | 'cancelled')) return invalid()
          const target = event.action === 'returned' ? 'draft' : event.action
          if (event.to !== target || (['returned', 'cancelled'].includes(event.action) && !event.reason.trim())) return invalid()
        }
      }
      partial.history.push(event)
      Object.assign(partial, event.values, { status: event.to })
      previous = event
    }
    if (!sameValues(item as InvoiceValues, partial) || item.status !== partial.status) return invalid()
    if (partial.status !== 'cancelled') {
      if (activeBookings.has(booking.id)) return invalid()
      activeBookings.add(booking.id)
    }
    ids.add(partial.id)
    return partial
  })
}
