import type { Identity } from '../../auth/live/types.ts'
import { hasPermission } from '../../auth/live/session.ts'
import { isUuid } from '../../records/service.ts'
import type { ServiceRequestOptions } from '../../../lib/api/client.ts'
import { SecureIdError } from '../../../lib/browser/uuid.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import { copyJsonValue } from '../../../lib/browser/data.ts'
import { parseAmount, todayDate, validateBooking, validatePayment, validateVerification, verificationBlock, workflowAccess } from './model.ts'
import { actorSnapshot, makeAudit } from './audit.ts'
import { decodeDemoSales, DemoWorkflowError, storageText as text } from './schema.ts'
import type { BookingValues, DemoBooking, DemoPayment, DemoSalesData, DemoSalesSnapshot, PaymentMethod, PaymentValues, VerificationValues } from './types.ts'
import { invoiceAccess, invoiceTransitionBlock, validateInvoice } from '../../finance/invoices/model.ts'
import type { DemoInvoice, InvoiceEvent, InvoiceTransition, InvoiceValues } from '../../finance/invoices/types.ts'
export { decodeDemoSales, DemoWorkflowError } from './schema.ts'

export interface DemoStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export const workflowErrorMessage = (cause: unknown) => cause instanceof DemoWorkflowError || cause instanceof SecureIdError ? cause.message : 'The demo action could not be completed. Try again.'
export const demoStorageKey = (organizationId: string) => 'analytical-crm:demo-sales:v1:' + encodeURIComponent(organizationId)

type Config = {
  organizationId: string
  storage: DemoStorage
  getIdentity: () => Identity | null
  now?: () => Date
  exclusive?: <Result>(operation: () => Result) => Promise<Result>
}
type StoreAction = 'reset' | 'create' | 'record' | 'submit' | 'verify' | 'invoice-create' | 'invoice-edit' | 'invoice-issue'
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
    snapshot = { data: data ? copyJsonValue(data) : null, error }
    listeners.forEach((listener) => listener())
  }
  function reload() {
    try { publish(read()) } catch (cause) { publish(null, workflowErrorMessage(cause)) }
  }
  function authorize(action: StoreAction) {
    const identity = config.getIdentity()
    const allowed = identity && (action === 'reset' ? identity.role === 'ceo' : action === 'invoice-create' ? invoiceAccess(identity).create : action === 'invoice-edit' ? invoiceAccess(identity).edit : action === 'invoice-issue' ? invoiceAccess(identity).issue : workflowAccess(identity)[action])
    if (!identity || identity.organization.id !== config.organizationId || !allowed) {
      throw new DemoWorkflowError('Your current session does not allow this demo action in this organization.')
    }
    return identity
  }
  function transact<Result>(action: StoreAction, change: (data: DemoSalesData, identity: Identity) => Result, options: ServiceRequestOptions = {}): Promise<Result> {
    const operation = () => {
      throwIfAborted(options.signal)
      const identity = authorize(action)
      const data = read()
      const result = change(data, identity)
      throwIfAborted(options.signal)
      const serialized = JSON.stringify(data)
      decodeDemoSales(serialized, config.organizationId)
      try { config.storage.setItem(key, serialized) } catch {
        throw new DemoWorkflowError('The demo could not be saved in this browser. No changes were applied. Free storage space or allow local storage, then retry.')
      }
      publish(data)
      return copyJsonValue(result)
    }
    const next = queue.then(() => config.exclusive ? config.exclusive(operation) : operation())
    queue = next.catch(() => {})
    return next
  }
  function markPending(data: DemoSalesData, identity: Identity, payment: DemoPayment) {
    payment.status = 'pending-accounts'
    payment.submittedAt = now().toISOString()
    payment.submittedBy = identity.user.id
    data.audit.push(makeAudit('payment-submitted', payment.bookingId, payment.id, payment.submittedAt, actorSnapshot(identity)))
  }
  reload()
  return {
    key,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    reload,
    resetDemo() {
      return transact('reset', (data) => Object.assign(data, decodeDemoSales(null, config.organizationId)))
    },
    createBooking(values: BookingValues, requestId: string, options?: ServiceRequestOptions) {
      return transact('create', (data, identity) => {
        const errors = validateBooking(values)
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        if (!text(requestId, 128)) throw new DemoWorkflowError('A submission identifier is required.')
        if (values.customerId && !hasPermission(identity, 'customers', 'read')) throw new DemoWorkflowError('Customer read permission is required to link a live customer.')
        if (values.prospectId && !hasPermission(identity, 'leads', 'read')) throw new DemoWorkflowError('Prospect read permission is required.')
        const fields = { customer: values.customer.trim(), customerId: values.customerId ?? null, prospectId: values.prospectId ?? null, title: values.title.trim(), amountPaise: parseAmount(values.amount)!, date: values.date, notes: values.notes.trim() }
        const existing = data.bookings.find((item) => item.id === requestId)
        if (existing) {
          if (Object.entries(fields).some(([field, value]) => existing[field as keyof DemoBooking] !== value)) throw new DemoWorkflowError('This submission was already used. Start a new booking.')
          return existing
        }
        const at = now().toISOString()
        const booking = { id: requestId, ...fields, confirmedAt: values.prospectId ? at : null, createdAt: at, createdBy: identity.user.id }
        data.bookings.unshift(booking)
        data.audit.push(makeAudit('booking-created', booking.id, null, booking.createdAt, actorSnapshot(identity)))
        return booking
      }, options)
    },
    linkBookingCustomer(bookingId: string, prospectId: string, customerId: string, customerName: string, options?: ServiceRequestOptions) {
      return transact('record', (data, identity) => {
        if (!hasPermission(identity, 'customers', 'read') || !hasPermission(identity, 'leads', 'update')) throw new DemoWorkflowError('Prospect update and customer read permissions are required.')
        const booking = data.bookings.find((item) => item.id === bookingId)
        if (!booking || booking.prospectId !== prospectId || !booking.confirmedAt) throw new DemoWorkflowError('A confirmed booking for this prospect is required.')
        if (!isUuid(customerId) || !customerName.trim() || customerName.length > 200) throw new DemoWorkflowError('A valid live customer is required.')
        if (booking.customerId && booking.customerId !== customerId) throw new DemoWorkflowError('This booking is already linked to another customer. It was not overwritten.')
        if (booking.customerId === customerId) return booking
        booking.customerId = customerId
        booking.customer = customerName
        return booking
      }, options)
    },
    recordPayment(values: PaymentValues, requestId: string, options?: ServiceRequestOptions & { submitForReview?: boolean }) {
      return transact('record', (data, identity) => {
        if (options?.submitForReview) authorize('submit')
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
        if (options?.submitForReview) markPending(data, identity, payment)
        return payment
      }, options)
    },
    submitToAccounts(bookingId: string, options?: ServiceRequestOptions) {
      return transact('submit', (data, identity) => {
        if (!data.bookings.some((booking) => booking.id === bookingId)) throw new DemoWorkflowError('This booking is unavailable in your organization.')
        const booking = data.bookings.find((item) => item.id === bookingId)!
        if (booking.prospectId && !booking.customerId) throw new DemoWorkflowError('Link this prospect booking to a live customer before submitting payments.')
        const eligible = data.payments.filter((payment) => payment.bookingId === bookingId && payment.status === 'recorded')
        if (!eligible.length) throw new DemoWorkflowError('There are no new payments to submit. Existing submissions remain in the queue.')
        for (const payment of eligible) markPending(data, identity, payment)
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
    createInvoice(values: InvoiceValues, requestId: string, options?: ServiceRequestOptions) {
      return transact('invoice-create', (data, identity) => {
        const errors = validateInvoice(values, data.bookings)
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        if (!text(requestId, 128)) throw new DemoWorkflowError('A submission identifier is required.')
        const fields = { bookingId: values.bookingId, date: values.date, dueDate: values.dueDate, notes: values.notes.trim() }
        const existing = data.invoices.find((invoice) => invoice.id === requestId)
        if (existing) {
          if (Object.keys(fields).some((field) => fields[field as keyof InvoiceValues] !== existing.history[0]!.values[field as keyof InvoiceValues])) throw new DemoWorkflowError('This submission was already used. Start a new invoice.')
          return existing
        }
        if (data.invoices.some((invoice) => invoice.bookingId === values.bookingId && invoice.status !== 'cancelled')) throw new DemoWorkflowError('This booking already has an active invoice. Open its existing invoice.')
        const invoice: DemoInvoice = { id: requestId, ...fields, amountPaise: data.bookings.find((booking) => booking.id === values.bookingId)!.amountPaise,
          status: 'draft', history: [{ sequence: 1, action: 'created', from: null, to: 'draft', at: now().toISOString(), by: actorSnapshot(identity), reason: '', values: fields }] }
        data.invoices.unshift(invoice)
        return invoice
      }, options)
    },
    updateInvoice(invoiceId: string, values: InvoiceValues, expectedRevision: number, options?: ServiceRequestOptions) {
      return transact('invoice-edit', (data, identity) => {
        const invoice = data.invoices.find((item) => item.id === invoiceId)
        if (!invoice || invoice.history.length !== expectedRevision) throw new DemoWorkflowError('The invoice changed or is unavailable. Close the form and reopen the latest record.')
        if (invoice.status !== 'draft') throw new DemoWorkflowError('Only draft invoices can be edited.')
        if (invoice.bookingId !== values.bookingId) throw new DemoWorkflowError('The linked booking cannot be changed. Cancel this draft and create another.')
        const errors = validateInvoice(values, data.bookings)
        if (Object.keys(errors).length) throw new DemoWorkflowError(Object.values(errors)[0])
        const fields = { bookingId: values.bookingId, date: values.date, dueDate: values.dueDate, notes: values.notes.trim() }
        if (Object.keys(fields).every((field) => fields[field as keyof InvoiceValues] === invoice[field as keyof InvoiceValues])) return invoice
        const at = now().toISOString()
        if (Date.parse(at) < Date.parse(invoice.history[invoice.history.length - 1]!.at)) throw new DemoWorkflowError('Check this device’s clock before saving.')
        invoice.history.push({ sequence: invoice.history.length + 1, action: 'updated', from: 'draft', to: 'draft', at, by: actorSnapshot(identity), reason: '', values: fields })
        Object.assign(invoice, fields)
        return invoice
      }, options)
    },
    transitionInvoice(invoiceId: string, action: InvoiceTransition, reason: string, expectedRevision: number, options?: ServiceRequestOptions) {
      return transact(action === 'issued' ? 'invoice-issue' : 'invoice-edit', (data, identity) => {
        const invoice = data.invoices.find((item) => item.id === invoiceId)
        if (!invoice || invoice.history.length !== expectedRevision) throw new DemoWorkflowError('The invoice changed or is unavailable. Reopen the latest record before deciding.')
        if (!['prepared', 'returned', 'issued', 'cancelled'].includes(action)) throw new DemoWorkflowError('Choose a supported invoice action.')
        const block = invoiceTransitionBlock(identity, invoice, action)
        if (block) throw new DemoWorkflowError(block)
        if (['returned', 'cancelled'].includes(action) && !reason.trim()) throw new DemoWorkflowError('Enter a reason for returning or cancelling the invoice.')
        if (reason.trim().length > 2000) throw new DemoWorkflowError('Use 2,000 characters or fewer.')
        if (action === 'issued' && invoice.date > todayDate(now())) throw new DemoWorkflowError('An invoice cannot be issued before its invoice date.')
        const at = now().toISOString()
        if (Date.parse(at) < Date.parse(invoice.history[invoice.history.length - 1]!.at)) throw new DemoWorkflowError('Check this device’s clock before deciding.')
        const status = action === 'returned' ? 'draft' : action
        const event: InvoiceEvent = { sequence: invoice.history.length + 1, action, from: invoice.status, to: status, at, by: actorSnapshot(identity), reason: reason.trim(),
          values: { bookingId: invoice.bookingId, date: invoice.date, dueDate: invoice.dueDate, notes: invoice.notes } }
        invoice.history.push(event)
        invoice.status = status
        return invoice
      }, options)
    },
  }
}
