import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { createJourneyStore, decodeJourney, followUpTotals, prospectInteractions, validateInteraction } from '../src/features/sales/prospects/journey.ts'
import { createConversionService, customerPrefill, customerMatches, readCatalog } from '../src/features/sales/prospects/services.ts'
import { filterProspectPage, customerTransactions } from '../src/features/sales/prospects/selectors.ts'
import { createDemoSalesStore, decodeDemoSales } from '../src/features/sales/workflow/store.ts'
import { validateBooking, bookingSummary } from '../src/features/sales/workflow/model.ts'
import { selectCeoWorkflow } from '../src/features/dashboard/live/workflowOverview.ts'
import { createRecordsService } from '../src/features/records/service.ts'
import { liveDestination } from '../src/features/auth/live/navigation.ts'
import { ApiError } from '../src/lib/api/errors.ts'
import { loadTsx } from './helpers/load-tsx.mjs'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { DemoSalesContext } from '../src/features/sales/workflow/context.ts'

const prospectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', customerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', otherId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const now = () => new Date('2026-11-15T12:00:00Z')
const identity = (role = 'sales', org = 'org-a') => ({ role, organization: { id: org, name: org }, user: { id: role + '-user', full_name: role, email: role + '@example.test' }, permissions: role === 'sales' ? ['leads:*', 'customers:read', 'customers:create', 'customers:update', 'deals:*'] : role === 'ceo' ? ['*:*'] : ['payments:*', 'invoices:*', 'customers:read', 'approvals:approve'] })
const prospect = { id: prospectId, name: 'Fictional prospect', email: 'test@example.test', phone: '123456', source: 'Referral', status: 'qualified', estimated_value: '1000.00', customer: null, assigned_to: null, created_at: now().toISOString(), updated_at: now().toISOString() }
const customer = { id: customerId, name: prospect.name, email: prospect.email, phone: prospect.phone, company_name: '', gst_number: '', address: '', notes: '', created_at: now().toISOString(), updated_at: now().toISOString() }
const bookingValues = { customer: prospect.name, prospectId, confirmed: true, customerId: null, title: 'Fictional service', amount: '1000', date: '2026-11-01', notes: 'Original booking note' }
const interaction = (changes = {}) => ({ at: '2026-11-01T10:00:00Z', method: 'call', outcome: 'follow-up', response: 'Please call again', notes: 'First note', nextDate: '2026-11-14', ...changes })
const envelope = (data) => ({ success: true, data })
function setup(options = {}) {
  let actor = identity(), live = structuredClone(prospect)
  const saved = new Map(), calls = [], customers = new Map((options.customers ?? []).map((item) => [item.id, structuredClone(item)]))
  const storage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => { if (options.storageFails) throw new Error('quota'); saved.set(key, value) } }
  const config = { organizationId: 'org-a', storage, getIdentity: () => actor, now }
  const financial = createDemoSalesStore(config), journey = createJourneyStore(config)
  const client = { async request(request, decode, requestOptions = {}) {
    requestOptions.signal?.throwIfAborted(); calls.push(request)
    if (request.path === '/api/v1/leads/' + prospectId + '/') {
      if (request.method === 'PATCH') { if (options.failPatch) { options.failPatch--; throw new ApiError('network', 'fixture failure') } if (!options.liePatch) live = { ...live, ...request.json } }
      return decode(envelope(live))
    }
    if (request.path === '/api/v1/customers/') {
      if (request.method === 'POST') {
        if (options.failPost) throw new ApiError('network', 'fixture failure')
        const created = { ...customer, ...request.json, id: customerId }; customers.set(customerId, created)
        if (options.postThenThrow) throw new ApiError('network', 'fixture uncertain response')
        return decode(envelope(created))
      }
      return decode(envelope({ count: customers.size, next: null, previous: null, results: [...customers.values()] }))
    }
    if (request.path.startsWith('/api/v1/customers/') && request.method === 'GET') {
      const id = request.path.split('/')[4], found = customers.get(id)
      if (!found) throw new ApiError('http', 'fixture missing', { status: 404 })
      return decode(envelope(found))
    }
    if (request.path === '/api/v1/leads/') return decode(envelope({ count: 1, next: null, previous: null, results: [live] }))
    assert.fail('Invented HTTP contract: ' + request.method + ' ' + request.path)
  } }
  const service = createConversionService({ client, financial, journey, getIdentity: () => actor })
  return { financial, journey, service, config, saved, calls, customers, options, client, getLive: () => live, setLive: (value) => { live = value }, setActor: (value) => { actor = value } }
}
const confirmed = (ctx) => ctx.financial.createBooking(bookingValues, 'booking')

test('Prospect Master search is page-scoped, case-insensitive and never mutates live records', () => {
  const rows = [prospect, { ...prospect, id: otherId, name: 'Other', email: '', phone: '', source: 'Website' }]
  for (const text of ['FICTIONAL', 'test@example', '123456', 'referral', prospectId]) assert.deepEqual(filterProspectPage(rows, text).map((item) => item.id), [prospectId])
  assert.equal(filterProspectPage(rows, 'missing').length, 0)
  assert.equal(rows[0].name, prospect.name)
})
test('prospect retrieval/editing retain the existing leads URL, fields and explicit relationship contract', async () => {
  const ctx = setup(), service = createRecordsService(ctx.client, 'leads')
  assert.equal((await service.retrieve(prospectId)).name, prospect.name)
  await service.update(prospectId, { name: 'Edited prospect', assigned_to: null, company: 'unsupported' })
  const patch = ctx.calls.find((request) => request.method === 'PATCH')
  assert.equal(patch.path, '/api/v1/leads/' + prospectId + '/')
  assert.deepEqual(patch.json, { name: 'Edited prospect', assigned_to: null })
})
test('repeatable interactions append beyond three calls, preserve notes/actors and sort by interaction time', async () => {
  const ctx = setup()
  for (let index = 1; index <= 10; index++) await ctx.journey.addInteraction(prospectId, interaction({ at: `2026-11-${String(index).padStart(2, '0')}T10:00:00Z`, notes: 'Note ' + index }), 'call-' + index)
  const rows = prospectInteractions(ctx.journey.getSnapshot().data, prospectId)
  assert.equal(rows.length, 10); assert.equal(rows[0].notes, 'Note 10'); assert.equal(rows[9].notes, 'Note 1')
  assert.equal(rows[0].by.id, 'sales-user')
  assert.deepEqual(followUpTotals(ctx.journey.getSnapshot().data, identity(), '2026-11-15'), { due: 0, overdue: 1 })
  const restored = createJourneyStore(ctx.config)
  assert.equal(restored.getSnapshot().data.interactions.length, 10)
  assert.equal('prospects' in restored.getSnapshot().data, false)
})
test('interaction duplicates are idempotent; different notes never overwrite an existing entry', async () => {
  const ctx = setup()
  await Promise.all([ctx.journey.addInteraction(prospectId, interaction(), 'same'), ctx.journey.addInteraction(prospectId, interaction(), 'same')])
  await assert.rejects(ctx.journey.addInteraction(prospectId, interaction({ notes: 'Overwrite' }), 'same'), /already used/)
  assert.equal(ctx.journey.getSnapshot().data.interactions.length, 1)
  assert.equal(ctx.journey.getSnapshot().data.interactions[0].notes, 'First note')
})
test('interaction validation rejects future/invalid dates, invalid method/outcome and blank responses', async () => {
  const ctx = setup()
  for (const values of [interaction({ at: '2026-02-30T10:00' }), interaction({ at: '2026-12-01T10:00Z' }), interaction({ method: 'fax' }), interaction({ outcome: 'invented' }), interaction({ response: '' }), interaction({ nextDate: '2026-10-01' })]) {
    assert.ok(Object.keys(validateInteraction(values, now())).length)
    await assert.rejects(ctx.journey.addInteraction(prospectId, values, 'invalid'))
  }
  assert.equal(ctx.saved.size, 0)
})
test('journal storage corruption/quota failures do not overwrite existing financial or note data', async () => {
  const ctx = setup(); await confirmed(ctx)
  const financial = ctx.config.storage.getItem(ctx.financial.key)
  ctx.saved.set(ctx.journey.key, '{broken')
  ctx.journey.reload(); assert.equal(ctx.journey.getSnapshot().data, null)
  await assert.rejects(ctx.journey.addInteraction(prospectId, interaction(), 'new'))
  assert.equal(ctx.saved.get(ctx.journey.key), '{broken'); assert.equal(ctx.saved.get(ctx.financial.key), financial)
  ctx.saved.delete(ctx.journey.key); ctx.options.storageFails = true
  await assert.rejects(ctx.journey.addInteraction(prospectId, interaction(), 'new'), /could not be saved/)
})
test('follow-up and journal commands respect role/session and organization boundaries', async () => {
  const ctx = setup(); await ctx.journey.addInteraction(prospectId, interaction(), 'call')
  const raw = ctx.config.storage.getItem(ctx.journey.key)
  for (const actor of [null, identity('accounts'), identity('sales', 'org-b')]) { ctx.setActor(actor); await assert.rejects(ctx.journey.addInteraction(prospectId, interaction(), 'blocked'), /session/); assert.equal(followUpTotals(ctx.journey.getSnapshot().data, actor), null) }
  assert.throws(() => decodeJourney(raw, 'org-b'), /unavailable/)
  assert.equal(ctx.config.storage.getItem(ctx.journey.key), raw)
})
test('prospect booking requires confirmation; payment is blocked until a real customer is linked', async () => {
  const ctx = setup()
  assert.ok(validateBooking({ ...bookingValues, confirmed: false }).confirmed)
  await assert.rejects(ctx.financial.createBooking({ ...bookingValues, confirmed: false }, 'bad'), /Confirm/)
  const booking = await confirmed(ctx)
  assert.equal(booking.prospectId, prospectId); assert.equal(booking.confirmedAt, now().toISOString())
  await assert.rejects(ctx.financial.recordPayment({ bookingId: booking.id, amount: '100', method: 'cash', date: '2026-11-01', reference: '', notes: '' }, 'receipt'), /live customer/)
})
test('conversion prefills only supported customer fields and conservatively recognizes existing matches', () => {
  const values = customerPrefill(prospect)
  assert.equal(values.name, prospect.name); assert.equal(values.email, prospect.email); assert.equal(values.phone, prospect.phone)
  assert.equal(values.company_name, ''); assert.equal('status' in values, false)
  assert.equal(customerMatches(customer, { email: ' TEST@EXAMPLE.TEST ' }), true)
  assert.equal(customerMatches(customer, { phone: '123-456' }), true)
  assert.equal(customerMatches(customer, { name: ' FICTIONAL PROSPECT ' }), true)
  assert.equal(customerMatches({ ...customer, email: '', phone: '' }, { email: ' ', phone: '---' }), false)
  values.name = 'Editable name'; assert.equal(prospect.name, 'Fictional prospect')
})
test('duplicate match prevents customer POST; linking an actual existing customer preserves prospect status and history', async () => {
  const ctx = setup({ customers: [customer] }); await confirmed(ctx); await ctx.journey.addInteraction(prospectId, interaction(), 'call')
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) }), /Potential existing/)
  assert.equal(ctx.calls.some((call) => call.method === 'POST'), false)
  await ctx.service.convert(prospectId, 'booking', { existingId: customerId })
  assert.equal(ctx.getLive().customer, customerId); assert.equal(ctx.getLive().status, 'qualified')
  assert.deepEqual(ctx.calls.find((call) => call.method === 'PATCH').json, { customer: customerId })
  assert.equal(ctx.journey.getSnapshot().data.interactions[0].notes, 'First note')
  assert.equal(ctx.journey.getSnapshot().data.links.length, 1)
})
test('new customer creation and linking complete through confirmed routes without a fabricated conversion endpoint', async () => {
  const ctx = setup(); await confirmed(ctx)
  const result = await ctx.service.convert(prospectId, 'booking', { customer: { ...customerPrefill(prospect), name: 'Edited customer' } })
  assert.equal(result.name, 'Edited customer')
  assert.equal(ctx.calls.filter((call) => call.method === 'POST').length, 1)
  assert.equal(ctx.financial.getSnapshot().data.bookings[0].customerId, customerId)
  assert.equal(ctx.journey.getSnapshot().data.attempts[0].state, 'linked')
  await ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) })
  assert.equal(ctx.calls.filter((call) => call.method === 'POST').length, 1)
  assert.equal(ctx.journey.getSnapshot().data.links.length, 1)
})
test('POST-success/PATCH-failure resumes with the created customer and never repeats creation', async () => {
  const ctx = setup({ failPatch: 1 }); await confirmed(ctx)
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) }))
  assert.equal(ctx.journey.getSnapshot().data.attempts[0].state, 'created')
  assert.equal(ctx.journey.getSnapshot().data.links.length, 0)
  assert.equal(ctx.financial.getSnapshot().data.bookings[0].customerId, null)
  await ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) })
  assert.equal(ctx.calls.filter((call) => call.method === 'POST').length, 1)
  assert.equal(ctx.getLive().customer, customerId)
})
test('uncertain POST outcome blocks repeat creation across refresh and can recover by selecting the created record', async () => {
  const ctx = setup({ postThenThrow: true }); await confirmed(ctx)
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) }))
  const restored = createJourneyStore(ctx.config)
  const service = createConversionService({ client: ctx.client, financial: ctx.financial, journey: restored, getIdentity: () => identity() })
  await assert.rejects(service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) }), /already attempted/)
  await service.convert(prospectId, 'booking', { existingId: customerId })
  assert.equal(ctx.calls.filter((call) => call.method === 'POST').length, 1)
})
test('an unconfirmed server relationship never produces local completion or unlocks payment', async () => {
  const ctx = setup({ customers: [customer], liePatch: true }); await confirmed(ctx)
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { existingId: customerId }), /could not be confirmed/)
  assert.equal(ctx.journey.getSnapshot().data.links.length, 0)
  assert.equal(ctx.financial.getSnapshot().data.bookings[0].customerId, null)
})
test('conversion requires the exact confirmed prospect booking and write permissions', async () => {
  const ctx = setup()
  await assert.rejects(ctx.service.convert(prospectId, 'missing', { existingId: customerId }), /confirmed/)
  assert.equal(ctx.calls.length, 0)
  await confirmed(ctx); ctx.setActor(identity('accounts'))
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { existingId: customerId }), /session/)
  assert.equal(ctx.calls.length, 0)
})

test('concurrent conversion submissions cannot create two customers', async () => {
  const ctx = setup(); await confirmed(ctx)
  const input = { customer: customerPrefill(prospect) }
  const results = await Promise.allSettled([ctx.service.convert(prospectId, 'booking', input), ctx.service.convert(prospectId, 'booking', input)])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(ctx.calls.filter((call) => call.method === 'POST').length, 1)
  assert.equal(ctx.journey.getSnapshot().data.links.length, 1)
})

test('conflicting live and saved customer identities are never silently overwritten', async () => {
  const ctx = setup({ customers: [customer, { ...customer, id: otherId }] }); await confirmed(ctx)
  await ctx.service.convert(prospectId, 'booking', { existingId: customerId })
  ctx.setLive({ ...ctx.getLive(), customer: otherId })
  const count = ctx.calls.filter((call) => call.method === 'PATCH').length
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { existingId: otherId }), /different customers/)
  assert.equal(ctx.calls.filter((call) => call.method === 'PATCH').length, count)
  assert.equal(ctx.financial.getSnapshot().data.bookings[0].customerId, customerId)
})

test('latest follow-up scheduling changes due counts without deleting older notes', async () => {
  const ctx = setup()
  await ctx.journey.addInteraction(prospectId, interaction({ nextDate: '2026-11-15' }), 'first')
  assert.deepEqual(followUpTotals(ctx.journey.getSnapshot().data, identity(), '2026-11-15'), { due: 1, overdue: 0 })
  await ctx.journey.addInteraction(prospectId, interaction({ at: '2026-11-02T10:00Z', notes: 'Rescheduled', nextDate: '2026-11-20' }), 'second')
  assert.deepEqual(followUpTotals(ctx.journey.getSnapshot().data, identity(), '2026-11-15'), { due: 0, overdue: 0 })
  assert.equal(ctx.journey.getSnapshot().data.interactions[0].notes, 'First note')
})

test('equal timestamps still identify the most recently appended interaction', async () => {
  const ctx = setup()
  await ctx.journey.addInteraction(prospectId, interaction(), 'first')
  await ctx.journey.addInteraction(prospectId, interaction({ notes: 'Later entry' }), 'second')
  assert.equal(prospectInteractions(ctx.journey.getSnapshot().data, prospectId)[0].id, 'second')
})

test('separate conversion coordinators share the durable creation guard', async () => {
  const ctx = setup(); await confirmed(ctx)
  const second = createConversionService({ client: ctx.client, financial: ctx.financial, journey: ctx.journey, getIdentity: () => identity() })
  await Promise.allSettled([ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) }), second.convert(prospectId, 'booking', { customer: customerPrefill(prospect) })])
  assert.equal(ctx.calls.filter((call) => call.method === 'POST').length, 1)
  assert.equal(ctx.customers.size, 1)
})
test('journal write failure prevents customer creation before POST', async () => {
  const ctx = setup(); await confirmed(ctx); ctx.options.storageFails = true
  await assert.rejects(ctx.service.convert(prospectId, 'booking', { customer: customerPrefill(prospect) }), /could not be saved/)
  assert.equal(ctx.calls.some((call) => call.method === 'POST'), false)
})
test('bounded catalog checking refuses partial/changing data and sends only confirmed pagination parameters', async () => {
  const calls = [], client = { request: async (request, decode) => { calls.push(request); return decode(envelope({ count: 1001, next: null, previous: null, results: [] })) } }
  await assert.rejects(readCatalog(client, 'customers'), /complete current catalog/)
  assert.deepEqual(Object.keys(calls[0].query).sort(), ['page', 'page_size', 'status'])
})
test('legacy bookings/payment relationships survive normalization and do not receive invented prospect links', async () => {
  const ctx = setup(); await ctx.financial.createBooking({ ...bookingValues, prospectId: null, customerId }, 'legacy')
  await ctx.financial.recordPayment({ bookingId: 'legacy', amount: '100', method: 'cash', date: '2026-11-01', reference: '', notes: '' }, 'payment')
  const source = JSON.parse(ctx.config.storage.getItem(ctx.financial.key)); delete source.bookings[0].prospectId; delete source.bookings[0].confirmedAt
  const raw = JSON.stringify(source), restored = decodeDemoSales(raw, 'org-a')
  assert.equal(restored.bookings[0].prospectId, null); assert.equal(restored.payments[0].bookingId, 'legacy')
  assert.equal(restored.payments[0].amountPaise, 10000)
})
test('customer transaction history matches IDs, preserves methods/statuses and never joins name-only records', async () => {
  const ctx = setup(); await ctx.financial.createBooking({ ...bookingValues, prospectId: null, customerId }, 'real-id')
  await ctx.financial.createBooking({ ...bookingValues, prospectId: null }, 'same-name-only')
  await ctx.financial.recordPayment({ bookingId: 'real-id', amount: '100', method: 'upi', date: '2026-11-01', reference: 'TEST-REF', notes: '' }, 'receipt')
  const result = customerTransactions(ctx.financial.getSnapshot().data, identity(), customerId)
  assert.equal(result.bookings.length, 1); assert.equal(result.payments[0].reference, 'TEST-REF'); assert.equal(result.payments[0].status, 'recorded')
  assert.equal(customerTransactions(ctx.financial.getSnapshot().data, identity('sales', 'org-b'), customerId), null)
  assert.equal(customerTransactions(ctx.financial.getSnapshot().data, identity('accounts'), customerId), null)
})

test('customer transaction display labels demo source, method, reference, notes, balance and booking navigation', async () => {
  const ctx = setup({ customers: [customer] }); await confirmed(ctx)
  await ctx.service.convert(prospectId, 'booking', { existingId: customerId })
  await ctx.financial.recordPayment({ bookingId: 'booking', amount: '200', method: 'upi', date: '2026-11-01', reference: 'FICTIONAL-UPI', notes: 'Keep receipt note' }, 'receipt')
  const { CustomerTransactionHistory } = await loadTsx(new URL('../src/features/sales/prospects/CustomerTransactions.tsx', import.meta.url))
  const html = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(CustomerTransactionHistory, { transactions: customerTransactions(ctx.financial.getSnapshot().data, identity(), customerId) })))
  for (const pattern of [/Demo booking value awaiting verification/, /Customer browser-demo payments/, /UPI/, /FICTIONAL-UPI/, /Keep receipt note/, /Payment recorded/, /1,000\.00/, /200\.00/, /\/live\/sales\/bookings\?booking=booking/]) assert.match(html, pattern)
})
test('confirmed prospect flow still synchronizes Cash/UPI/Online decisions with Sales and unchanged CEO totals', async () => {
  const ctx = setup({ customers: [customer] }); await confirmed(ctx)
  await ctx.service.convert(prospectId, 'booking', { existingId: customerId })
  for (const [method, amount, reference] of [['cash', '200', ''], ['upi', '300', 'TEST-UPI'], ['online', '100', 'TEST-ONLINE']]) await ctx.financial.recordPayment({ bookingId: 'booking', amount, method, reference, date: '2026-11-01', notes: '' }, method)
  await ctx.financial.submitToAccounts('booking'); ctx.setActor(identity('accounts'))
  await ctx.financial.decidePayment('cash', { outcome: 'verified', reason: '' }); await ctx.financial.decidePayment('upi', { outcome: 'rejected', reason: 'Mismatch' })
  const data = ctx.financial.getSnapshot().data, totals = selectCeoWorkflow(data, identity('ceo'))
  assert.equal(totals.verifiedPaise, 20000); assert.equal(totals.outstandingPaise, 80000)
  assert.equal(bookingSummary(data.bookings[0], data.payments).remainingPaise, 70000)
  assert.equal(data.payments.find((payment) => payment.id === 'upi').decision.reason, 'Mismatch')
})
test('new Sales deep links restore only permitted paths and retain the legacy prospect route', () => {
  for (const path of ['/live/sales/prospects', '/live/sales/prospects/' + prospectId, '/live/sales/prospects/' + prospectId + '/convert?booking=booking', '/live/sales/bookings/new?prospect=' + prospectId, '/live/sales/customers/' + customerId, '/live/sales/leads?status=won']) assert.equal(liveDestination(identity(), path), path)
  assert.equal(liveDestination(identity('accounts'), '/live/sales/prospects'), '/live/finance')
  const readOnly = { ...identity(), permissions: ['leads:read', 'customers:read', 'deals:read'] }
  assert.equal(liveDestination(readOnly, '/live/sales/bookings'), '/live/sales/bookings')
  assert.equal(liveDestination(readOnly, '/live/sales/bookings/new'), '/live/sales')
  assert.equal(liveDestination(readOnly, '/live/sales/prospects/' + prospectId + '/convert?booking=booking'), '/live/sales')
  const prospectsOnly = { ...identity(), permissions: ['leads:read'] }
  assert.equal(liveDestination(prospectsOnly, '/live/sales/bookings'), '/live/sales')
})
test('confirmed-booking form and repeatable call history render without native randomUUID', async () => {
  const { BookingForm } = await loadTsx(new URL('../src/features/sales/workspace/BookingForm.tsx', import.meta.url)), { InteractionList } = await loadTsx(new URL('../src/features/sales/prospects/Interactions.tsx', import.meta.url))
  const ctx = setup(); await ctx.journey.addInteraction(prospectId, interaction(), 'call-1'); await ctx.journey.addInteraction(prospectId, interaction({ at: '2026-11-02T10:00:00Z', notes: 'Second note' }), 'call-2')
  const session = createDjangoSession({ login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }), me: async () => identity() }, ctx.client)
  await session.signIn({ email: 'test@example.test', password: 'synthetic' })
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto'); Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true })
  try {
    const html = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(SessionContext.Provider, { value: session }, createElement(DemoSalesContext.Provider, { value: ctx.financial }, createElement(BookingForm, { prospect, onSaved() {}, onCancel() {} })))))
    assert.match(html, /Confirm and save booking/); assert.match(html, /confirmed this booking/); assert.match(html, /1000\.00/)
    const history = renderToStaticMarkup(createElement(InteractionList, { rows: prospectInteractions(ctx.journey.getSnapshot().data, prospectId) }))
    assert.match(history, /Call 2/); assert.match(history, /First note/); assert.match(history, /Second note/); assert.match(history, /Newest interaction/)
  } finally { Object.defineProperty(globalThis, 'crypto', descriptor) }
})
