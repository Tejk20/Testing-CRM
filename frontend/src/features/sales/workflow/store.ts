import type { Identity } from '../../auth/live/types.ts'
import type { ServiceRequestOptions } from '../../../lib/api/client.ts'
import { MAX_AMOUNT_PAISE, normalizeReference, parseAmount, todayDate, validDate, validateBooking, validatePayment, workflowAccess } from './model.ts'
import type { BookingValues, DemoBooking, DemoPayment, DemoSalesData, DemoSalesSnapshot, PaymentMethod, PaymentValues } from './types.ts'

export interface DemoStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export class DemoWorkflowError extends Error {}
export const workflowErrorMessage = (cause: unknown) => cause instanceof DemoWorkflowError ? cause.message : 'The demo action could not be completed. Try again.'
export const demoStorageKey = (organizationId: string) => 'analytical-crm:demo-sales:v1:' + encodeURIComponent(organizationId)
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown, max = 200) => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const notes = (value: unknown) => typeof value === 'string' && value.length <= 2000
const amount = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= MAX_AMOUNT_PAISE
const timestamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))
function unreadable(): never { throw new DemoWorkflowError('Saved demo data is unavailable or incompatible. It has not been replaced. Retry loading it.') }

/** Treat browser storage as untrusted, including its organization and payment relationships. */
export function decodeDemoSales(raw: string | null, organizationId: string): DemoSalesData {
  if (raw === null) return { version: 1, organizationId, bookings: [], payments: [] }
  let value: unknown
  try { value = JSON.parse(raw) } catch { return unreadable() }
  if (!record(value) || value.version !== 1 || value.organizationId !== organizationId
    || !Array.isArray(value.bookings) || !Array.isArray(value.payments)
    || value.bookings.length > 10000 || value.payments.length > 10000) return unreadable()
  const ids = new Set<string>()
  const bookings: DemoBooking[] = []
  for (const item of value.bookings) {
    if (!record(item) || !text(item.id, 128) || ids.has(String(item.id)) || !text(item.customer) || !text(item.title)
      || !amount(item.amountPaise) || typeof item.date !== 'string' || !validDate(item.date)
      || !notes(item.notes) || !timestamp(item.createdAt) || !text(item.createdBy, 128)) return unreadable()
    ids.add(String(item.id))
    bookings.push(item as DemoBooking)
  }
  const payments: DemoPayment[] = []
  const references = new Set<string>()
  const totals = new Map<string, number>()
  for (const item of value.payments) {
    if (!record(item) || !text(item.id, 128) || ids.has(String(item.id)) || typeof item.bookingId !== 'string'
      || !bookings.some((booking) => booking.id === item.bookingId) || !amount(item.amountPaise)
      || !['cash', 'upi', 'online'].includes(String(item.method)) || typeof item.date !== 'string' || !validDate(item.date)
      || typeof item.reference !== 'string' || !notes(item.notes) || !timestamp(item.createdAt) || !text(item.createdBy, 128)
      || !['recorded', 'pending-accounts'].includes(String(item.status))) return unreadable()
    if (item.method === 'cash' ? item.reference !== '' : !text(item.reference, 120)) return unreadable()
    if (item.status === 'recorded' ? item.submittedAt !== null || item.submittedBy !== null
      : !timestamp(item.submittedAt) || !text(item.submittedBy, 128)) return unreadable()
    if (item.method !== 'cash') {
      const reference = normalizeReference(item.reference)
      if (references.has(reference)) return unreadable()
      references.add(reference)
    }
    ids.add(String(item.id))
    const total = (totals.get(item.bookingId) ?? 0) + Number(item.amountPaise)
    const booking = bookings.find((entry) => entry.id === item.bookingId)
    if (!booking || !Number.isSafeInteger(total) || total > booking.amountPaise) return unreadable()
    totals.set(item.bookingId, total)
    payments.push(item as DemoPayment)
  }
  return { version: 1, organizationId, bookings, payments }
}

type Config = {
  organizationId: string
  storage: DemoStorage
  getIdentity: () => Identity | null
  now?: () => Date
  exclusive?: <Result>(operation: () => Result) => Promise<Result>
}
export function createDemoSalesStore(config: Config) {
  const key = demoStorageKey(config.organizationId)
  const now = config.now ?? (() => new Date())
  const listeners = new Set<() => void>()
  let snapshot: DemoSalesSnapshot = { data: null, error: null }
  let queue: Promise<unknown> = Promise.resolve()
  const read = () => {
    try { return decodeDemoSales(config.storage.getItem(key), config.organizationId) }
    catch (cause) {
      if (cause instanceof DemoWorkflowError) throw cause
      throw new DemoWorkflowError('Browser storage is unavailable. Enable local storage and retry; nothing has been saved.')
    }
  }
  function publish(data: DemoSalesData | null, error: string | null = null) {
    // Store snapshots are detached from caller-owned objects.
    snapshot = { data: data ? structuredClone(data) : null, error }
    listeners.forEach((listener) => listener())
  }
  function reload() {
    try { publish(read()) } catch (cause) { publish(null, workflowErrorMessage(cause)) }
  }
  function authorize(action: 'create' | 'record' | 'submit') {
    const identity = config.getIdentity()
    if (!identity || identity.organization.id !== config.organizationId || !workflowAccess(identity)[action]) {
      throw new DemoWorkflowError('Your current session does not allow this demo action in this organization.')
    }
    return identity
  }
  function transact<Result>(action: 'create' | 'record' | 'submit', change: (data: DemoSalesData, identity: Identity) => Result, options: ServiceRequestOptions = {}): Promise<Result> {
    const operation = () => {
      options.signal?.throwIfAborted()
      const identity = authorize(action)
      const data = read()
      const result = change(data, identity)
      options.signal?.throwIfAborted()
      const serialized = JSON.stringify(data)
      decodeDemoSales(serialized, config.organizationId)
      try { config.storage.setItem(key, serialized) } catch {
        throw new DemoWorkflowError('The demo could not be saved in this browser. No changes were applied. Free storage space or allow local storage, then retry.')
      }
      publish(data)
      return structuredClone(result)
    }
    const next = queue.then(() => config.exclusive ? config.exclusive(operation) : operation())
    queue = next.catch(() => {})
    return next
  }
  reload()
  return {
    key,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    reload,
    createBooking(values: BookingValues, requestId: string, options?: ServiceRequestOptions) {
      return transact('create', (data, identity) => {
        const errors = validateBooking(values)
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        if (!text(requestId, 128)) throw new DemoWorkflowError('A submission identifier is required.')
        const fields = { customer: values.customer.trim(), title: values.title.trim(), amountPaise: parseAmount(values.amount)!, date: values.date, notes: values.notes.trim() }
        const existing = data.bookings.find((item) => item.id === requestId)
        if (existing) {
          if (Object.entries(fields).some(([field, value]) => existing[field as keyof DemoBooking] !== value)) throw new DemoWorkflowError('This submission was already used. Start a new booking.')
          return existing
        }
        const booking = { id: requestId, ...fields, createdAt: now().toISOString(), createdBy: identity.user.id }
        data.bookings.unshift(booking)
        return booking
      }, options)
    },
    recordPayment(values: PaymentValues, requestId: string, options?: ServiceRequestOptions) {
      return transact('record', (data, identity) => {
        if (!text(requestId, 128)) throw new DemoWorkflowError('A submission identifier is required.')
        const fields = { bookingId: values.bookingId, amountPaise: parseAmount(values.amount), method: values.method,
          date: values.date, reference: values.method === 'cash' ? '' : values.reference.trim(), notes: values.notes.trim() }
        const existing = data.payments.find((item) => item.id === requestId)
        if (existing) {
          if (Object.entries(fields).some(([field, value]) => existing[field as keyof DemoPayment] !== value)) throw new DemoWorkflowError('This submission was already used. Start a new payment.')
          return existing
        }
        const errors = validatePayment(values, data.bookings, data.payments, todayDate(now()))
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        const payment: DemoPayment = { id: requestId, ...fields, amountPaise: fields.amountPaise!, method: values.method as PaymentMethod,
          createdAt: now().toISOString(), createdBy: identity.user.id, status: 'recorded', submittedAt: null, submittedBy: null }
        data.payments.unshift(payment)
        return payment
      }, options)
    },
    submitToAccounts(bookingId: string, options?: ServiceRequestOptions) {
      return transact('submit', (data, identity) => {
        if (!data.bookings.some((booking) => booking.id === bookingId)) throw new DemoWorkflowError('This booking is unavailable in your organization.')
        const eligible = data.payments.filter((payment) => payment.bookingId === bookingId && payment.status === 'recorded')
        if (!eligible.length) throw new DemoWorkflowError('There are no new payments to submit. Existing submissions remain in the queue.')
        for (const payment of eligible) {
          payment.status = 'pending-accounts'
          payment.submittedAt = now().toISOString()
          payment.submittedBy = identity.user.id
        }
        return eligible.length
      }, options)
    },
  }
}
