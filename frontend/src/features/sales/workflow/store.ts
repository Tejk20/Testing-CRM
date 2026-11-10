import type { Identity } from '../../auth/live/types.ts'
import type { ServiceRequestOptions } from '../../../lib/api/client.ts'
import { parseAmount, todayDate, validateBooking, validatePayment, validateVerification, verificationBlock, workflowAccess } from './model.ts'
import { actorSnapshot, makeAudit } from './audit.ts'
import { decodeDemoSales, DemoWorkflowError, storageText as text } from './schema.ts'
import type { BookingValues, DemoBooking, DemoPayment, DemoSalesData, DemoSalesSnapshot, PaymentMethod, PaymentValues, VerificationValues } from './types.ts'
export { decodeDemoSales, DemoWorkflowError } from './schema.ts'

export interface DemoStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export const workflowErrorMessage = (cause: unknown) => cause instanceof DemoWorkflowError ? cause.message : 'The demo action could not be completed. Try again.'
export const demoStorageKey = (organizationId: string) => 'analytical-crm:demo-sales:v1:' + encodeURIComponent(organizationId)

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
  function authorize(action: 'create' | 'record' | 'submit' | 'verify') {
    const identity = config.getIdentity()
    if (!identity || identity.organization.id !== config.organizationId || !workflowAccess(identity)[action]) {
      throw new DemoWorkflowError('Your current session does not allow this demo action in this organization.')
    }
    return identity
  }
  function transact<Result>(action: 'create' | 'record' | 'submit' | 'verify', change: (data: DemoSalesData, identity: Identity) => Result, options: ServiceRequestOptions = {}): Promise<Result> {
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
        data.audit.push(makeAudit('booking-created', booking.id, null, booking.createdAt, actorSnapshot(identity)))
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
          createdAt: now().toISOString(), createdBy: identity.user.id, status: 'recorded', submittedAt: null, submittedBy: null, decision: null }
        data.payments.unshift(payment)
        data.audit.push(makeAudit('payment-recorded', payment.bookingId, payment.id, payment.createdAt, actorSnapshot(identity)))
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
          data.audit.push(makeAudit('payment-submitted', payment.bookingId, payment.id, payment.submittedAt, actorSnapshot(identity)))
        }
        return eligible.length
      }, options)
    },
    decidePayment(paymentId: string, values: VerificationValues, options?: ServiceRequestOptions) {
      return transact('verify', (data, identity) => {
        const payment = data.payments.find((item) => item.id === paymentId)
        if (!payment) throw new DemoWorkflowError('This payment is unavailable in your organization.')
        const block = verificationBlock(identity, payment)
        if (block) throw new DemoWorkflowError(block)
        const errors = validateVerification(values)
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        const at = now().toISOString()
        if (Date.parse(at) < Date.parse(payment.submittedAt!)) throw new DemoWorkflowError('The decision time is before submission. Check this device’s clock.')
        const by = actorSnapshot(identity)
        payment.status = values.outcome
        payment.decision = { outcome: values.outcome, reason: values.reason.trim(), at, by }
        data.audit.push(makeAudit(values.outcome === 'verified' ? 'payment-verified' : 'payment-rejected', payment.bookingId, payment.id, at, by, payment.decision.reason))
        return payment
      }, options)
    },
  }
}
