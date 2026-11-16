import { MAX_AMOUNT_PAISE, normalizeReference, validDate } from './model.ts'
import { expectedAudit } from './audit.ts'
import { isUuid } from '../../records/service.ts'
import { decodeInvoices } from '../../finance/invoices/schema.ts'
import type { DemoActor, DemoAuditEvent, DemoBooking, DemoPayment, DemoSalesData } from './types.ts'

export class DemoWorkflowError extends Error {}
export const storageText = (value: unknown, max = 200) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const notes = (value: unknown) => typeof value === 'string' && value.length <= 2000
const amount = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= MAX_AMOUNT_PAISE
const timestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))
const actor = (value: unknown): value is DemoActor => record(value) && storageText(value.id, 128)
  && (value.name === null || storageText(value.name, 150))
  && (value.role === null || ['ceo', 'admin', 'sales', 'accounts', 'operations'].includes(String(value.role)))
function unreadable(): never { throw new DemoWorkflowError('Saved demo data is unavailable or incompatible. It has not been replaced. Retry loading it.') }

/** Upgrade older snapshots in memory only; the next successful mutation persists version 3. */
export function decodeDemoSales(raw: string | null, organizationId: string): DemoSalesData {
  if (raw === null) return { version: 3, organizationId, bookings: [], payments: [], audit: [], invoices: [] }
  let value: unknown
  try { value = JSON.parse(raw) } catch { return unreadable() }
  if (!record(value) || ![1, 2, 3].includes(Number(value.version)) || typeof value.version !== 'number' || value.organizationId !== organizationId
    || !Array.isArray(value.bookings) || !Array.isArray(value.payments)
    || value.bookings.length > 10000 || value.payments.length > 10000) return unreadable()
  const legacy = value.version === 1
  const ids = new Set<string>()
  const bookings: DemoBooking[] = []
  const bookingMap = new Map<string, DemoBooking>()
  for (const item of value.bookings) {
    if (!record(item) || !storageText(item.id, 128) || ids.has(String(item.id)) || !storageText(item.customer) || !storageText(item.title)
      || !amount(item.amountPaise) || typeof item.date !== 'string' || !validDate(item.date)
      || !notes(item.notes) || !timestamp(item.createdAt) || !storageText(item.createdBy, 128)) return unreadable()
    if (item.customerId != null && (typeof item.customerId !== 'string' || !isUuid(item.customerId))) return unreadable()
    if (item.prospectId != null && (typeof item.prospectId !== 'string' || !isUuid(item.prospectId) || !timestamp(item.confirmedAt))) return unreadable()
    if (item.prospectId == null && item.confirmedAt != null) return unreadable()
    ids.add(String(item.id))
    const booking = { ...item, customerId: item.customerId ?? null, prospectId: item.prospectId ?? null, confirmedAt: item.confirmedAt ?? null } as DemoBooking
    bookings.push(booking)
    bookingMap.set(booking.id, booking)
  }
  const payments: DemoPayment[] = []
  const references = new Set<string>()
  const totals = new Map<string, number>()
  for (const item of value.payments) {
    if (!record(item) || !storageText(item.id, 128) || ids.has(String(item.id)) || typeof item.bookingId !== 'string'
      || !bookingMap.has(item.bookingId) || !amount(item.amountPaise)
      || !['cash', 'upi', 'online'].includes(String(item.method)) || typeof item.date !== 'string' || !validDate(item.date)
      || typeof item.reference !== 'string' || !notes(item.notes) || !timestamp(item.createdAt) || !storageText(item.createdBy, 128)
      || !(legacy ? ['recorded', 'pending-accounts'] : ['recorded', 'pending-accounts', 'verified', 'rejected']).includes(String(item.status))) return unreadable()
    if (item.method === 'cash' ? item.reference !== '' : !storageText(item.reference, 120)) return unreadable()
    if (item.status === 'recorded' ? item.submittedAt !== null || item.submittedBy !== null
      : !timestamp(item.submittedAt) || !storageText(item.submittedBy, 128)) return unreadable()
    if (item.status !== 'recorded' && Date.parse(String(item.submittedAt)) < Date.parse(String(item.createdAt))) return unreadable()
    const decided = item.status === 'verified' || item.status === 'rejected'
    if (!legacy) {
      if (!decided && item.decision !== null) return unreadable()
      if (decided) {
        const decision = item.decision
        if (!record(decision) || decision.outcome !== item.status || !timestamp(decision.at) || !actor(decision.by)
          || decision.by.role === null || decision.by.role === 'sales' || decision.by.id === item.createdBy || decision.by.id === item.submittedBy
          || !notes(decision.reason) || (item.status === 'rejected' && !storageText(decision.reason, 2000))
          || Date.parse(String(decision.at)) < Date.parse(String(item.submittedAt))) return unreadable()
      }
    }
    if (item.method !== 'cash') {
      const reference = normalizeReference(item.reference)
      if (references.has(reference)) return unreadable()
      references.add(reference)
    }
    ids.add(String(item.id))
    if (item.status !== 'rejected') {
      const total = (totals.get(item.bookingId) ?? 0) + Number(item.amountPaise)
      const booking = bookingMap.get(item.bookingId)!
      if (!Number.isSafeInteger(total) || total > booking.amountPaise) return unreadable()
      totals.set(item.bookingId, total)
    }
    payments.push({ ...item, decision: legacy ? null : item.decision } as DemoPayment)
  }
  const data: DemoSalesData = { version: 3, organizationId, bookings, payments, audit: [], invoices: [] }
  try {
    if (value.version === 3) data.invoices = decodeInvoices(value.invoices, bookings, ids)
    else if (value.invoices !== undefined && (!Array.isArray(value.invoices) || value.invoices.length)) return unreadable()
  } catch { return unreadable() }
  const expected = expectedAudit(data)
  if (legacy) {
    data.audit = expected.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    return data
  }
  if (!Array.isArray(value.audit) || value.audit.length !== expected.length) return unreadable()
  const expectedMap = new Map(expected.map((event) => [event.id, event]))
  const eventIds = new Set<string>()
  for (const event of value.audit) {
    if (!record(event) || typeof event.id !== 'string' || eventIds.has(event.id) || !actor(event.by) || typeof event.legacy !== 'boolean') return unreadable()
    const match = expectedMap.get(event.id)
    if (!match || ['bookingId', 'paymentId', 'action', 'at', 'from', 'to', 'reason'].some((key) => event[key] !== match[key as keyof DemoAuditEvent])
      || event.by.id !== match.by.id) return unreadable()
    if (event.legacy ? event.by.name !== null || event.by.role !== null : event.by.role === null) return unreadable()
    if (event.action === 'payment-verified' || event.action === 'payment-rejected') {
      if (event.legacy || event.by.name !== match.by.name || event.by.role !== match.by.role) return unreadable()
    }
    eventIds.add(event.id)
    data.audit.push(event as DemoAuditEvent)
  }
  return data
}
