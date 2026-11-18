import type { ApiClient, ServiceRequestOptions } from '../../../lib/api/client.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import { createRecordsService, type Customer, type Lead, type RecordInput, type ResourceKind } from '../../records/service.ts'
import { hasPermission } from '../../auth/live/session.ts'
import type { Identity } from '../../auth/live/types.ts'
import type { createDemoSalesStore } from '../workflow/store.ts'
import { DemoWorkflowError } from '../workflow/store.ts'
import type { createJourneyStore } from './journey.ts'

/** Existing pagination only. No unsupported search/customer filter is sent to Django. */
export async function readCatalog<Kind extends ResourceKind>(client: ApiClient, kind: Kind, options?: ServiceRequestOptions) {
  const service = createRecordsService(client, kind), rows: Awaited<ReturnType<typeof service.list>>['results'] = []
  const ids = new Set<string>()
  let count: number | null = null
  for (let page = 1; page <= 50; page++) {
    const result = await service.list(page, '', options)
    if (result.count > 1000 || (count !== null && result.count !== count)) throw new DemoWorkflowError('A complete current catalog could not be checked. Retry when editing settles; server-side search/relationship filtering is needed for larger catalogs.')
    count = result.count
    for (const item of result.results) { if (ids.has(item.id)) throw new DemoWorkflowError('The catalog changed during loading. Retry the check.'); ids.add(item.id); rows.push(item) }
    if (!result.next) { if (rows.length !== count) throw new DemoWorkflowError('The catalog is incomplete. No customer was created.'); return rows }
  }
  throw new DemoWorkflowError('The catalog check reached its safe limit. No customer was created.')
}
const normalize = (value: string) => value.trim().toLowerCase()
export function customerMatches(customer: Customer, input: RecordInput) {
  const email = normalize(input.email ?? ''), phone = (input.phone ?? '').replace(/\D/g, ''), name = normalize(input.name ?? '')
  return (!!email && normalize(customer.email) === email) || (!!phone && customer.phone.replace(/\D/g, '') === phone) || (!!name && normalize(customer.name) === name)
}
export function customerPrefill(prospect: Lead): Record<string, string> {
  return { name: prospect.name, email: prospect.email, phone: prospect.phone, company_name: '', gst_number: '', address: '', notes: '' }
}
export function createConversionService(config: { client: ApiClient; financial: ReturnType<typeof createDemoSalesStore>; journey: ReturnType<typeof createJourneyStore>; getIdentity: () => Identity | null }) {
  let running = false
  return {
    async convert(prospectId: string, bookingId: string, input: { existingId?: string; customer?: RecordInput }, options: ServiceRequestOptions = {}) {
      if (running) throw new DemoWorkflowError('A customer-linking operation is already in progress.')
      running = true
      try {
        const identity = config.getIdentity(), originalUser = identity?.user.id, originalOrg = identity?.organization.id
        const check = () => {
          throwIfAborted(options.signal)
          const current = config.getIdentity()
          if (!current || current.user.id !== originalUser || current.organization.id !== originalOrg || !hasPermission(current, 'leads', 'read') || !hasPermission(current, 'leads', 'update') || !hasPermission(current, 'customers', 'read') || !hasPermission(current, 'deals', 'read') || !hasPermission(current, 'deals', 'update')) throw new DemoWorkflowError('Your current session cannot link this prospect booking.')
          const data = config.financial.getSnapshot().data
          const booking = data?.bookings.find((item) => item.id === bookingId)
          if (data?.organizationId !== originalOrg || !booking || booking.prospectId !== prospectId || !booking.confirmedAt) throw new DemoWorkflowError('A confirmed demo booking for this live prospect is required.')
          return booking
        }
        let booking = check()
        const prospects = createRecordsService(config.client, 'leads'), customers = createRecordsService(config.client, 'customers')
        let prospect = await prospects.retrieve(prospectId, options)
        check(); config.journey.reload()
        const history = config.journey.getSnapshot()
        if (!history.data || history.data.organizationId !== originalOrg) throw new DemoWorkflowError(history.error ?? 'Local recovery history is unavailable. No customer creation was started.')
        const attempt = history.data.attempts.find((item) => item.prospectId === prospectId)
        if (new Set([prospect.customer, booking.customerId, attempt?.customerId].filter(Boolean)).size > 1) throw new DemoWorkflowError('The prospect, booking or recovery journal refer to different customers. No relationship was overwritten. Ask your administrator to reconcile the live relationship.')
        const known = prospect.customer ?? booking.customerId ?? attempt?.customerId ?? input.existingId
        let customer: Customer
        if (known) {
          if (input.existingId && input.existingId !== known) throw new DemoWorkflowError('A customer is already linked or pending recovery. That identity cannot be overwritten.')
          customer = await customers.retrieve(known, options)
        } else {
          if (!input.customer || !hasPermission(config.getIdentity()!, 'customers', 'create')) throw new DemoWorkflowError('Select an existing customer or supply a permitted customer form.')
          if (attempt) throw new DemoWorkflowError('Creation was already attempted and its outcome may be uncertain. Inspect CRM and select the existing record; do not repeat creation.')
          const catalog = await readCatalog(config.client, 'customers', options); check()
          const matches = catalog.filter((item) => customerMatches(item, input.customer!))
          if (matches.length) throw new DemoWorkflowError('Potential existing customer found: ' + matches.slice(0, 3).map((item) => item.name + ' (' + item.id + ')').join(', ') + '. Select an existing customer instead.')
          await config.journey.beginCreation(prospectId, bookingId, options); check()
          // No automatic retry: the durable intent blocks repeat POST after an uncertain network outcome.
          customer = await customers.create(input.customer, options)
          try { await config.journey.rememberCustomer(prospectId, customer.id) } catch { throw new DemoWorkflowError('Customer ' + customer.id + ' was created, but local recovery could not be saved. Inspect CRM and link that existing record; do not create it again.') }
        }
        check()
        prospect = await prospects.retrieve(prospectId, options)
        check()
        if (prospect.customer && prospect.customer !== customer.id) throw new DemoWorkflowError('The prospect was linked to another customer while this form was open. No relationship was overwritten.')
        if (!prospect.customer) await prospects.update(prospectId, { customer: customer.id }, options)
        // The server relationship must be confirmed before the demo booking is linked or completion is recorded.
        prospect = await prospects.retrieve(prospectId, options); check()
        if (prospect.customer !== customer.id) throw new DemoWorkflowError('The live customer relationship could not be confirmed. Inspect the prospect and retry linking.')
        booking = await config.financial.linkBookingCustomer(bookingId, prospectId, customer.id, customer.name, options)
        await config.journey.finishLink(prospectId, booking.id, customer.id, options)
        return customer
      } finally { running = false }
    },
  }
}
