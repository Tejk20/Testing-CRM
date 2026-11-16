import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import { decodeDjangoError } from '../src/lib/api/django.ts'
import { createApiClient } from '../src/lib/api/client.ts'
import { createRecordsService } from '../src/features/records/service.ts'
import { recordMutationValues, recordValues } from '../src/features/records/fields.ts'
import { createRecordMutation, RecordWriteUncertainError, uncertainCreate } from '../src/features/records/mutation.ts'
import { createJourneyStore, followUpTotals, prospectInteractions } from '../src/features/sales/prospects/journey.ts'
import { createConversionService } from '../src/features/sales/prospects/services.ts'
import { createDemoSalesStore } from '../src/features/sales/workflow/store.ts'
import { bookingSummary } from '../src/features/sales/workflow/model.ts'
import { customerTransactions } from '../src/features/sales/prospects/selectors.ts'
import { selectCeoWorkflow } from '../src/features/dashboard/live/workflowOverview.ts'
import { selectReceivables } from '../src/features/finance/invoices/model.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { liveDestination, liveHome } from '../src/features/auth/live/navigation.ts'

const prospectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', customerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', otherId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const stamp = '2026-11-15T12:00:00Z', now = () => new Date(stamp)
const prospect = { id: prospectId, name: 'Fictional prospect', email: 'fictional@example.test', phone: '9000000123', source: 'Referral', status: 'qualified', estimated_value: '1000.00', customer: null, assigned_to: null, created_at: stamp, updated_at: stamp }
const customer = { id: customerId, name: 'Fictional customer', email: 'fictional@example.test', phone: '9000000123', company_name: '', gst_number: '', address: '', notes: 'Original notes', created_at: stamp, updated_at: stamp }
const identity = (role = 'sales', org = 'org-a') => ({ role, user: { id: role + '-user', full_name: 'Fictional ' + role, email: role + '@example.test' }, organization: { id: org, name: org }, permissions: role === 'ceo' ? ['*:*'] : role === 'sales' ? ['leads:*', 'customers:read', 'customers:create', 'customers:update', 'deals:*'] : ['payments:*', 'invoices:*', 'approvals:approve', 'customers:read'] })
const envelope = (value, status = 200) => new Response(JSON.stringify({ success: true, data: value }), { status, headers: { 'Content-Type': 'application/json' } })
function fixture(options = {}) {
  const requests = [], rows = { leads: [], customers: [] }
  const client = createApiClient({ baseUrl: 'https://fixture.invalid', decodeError: decodeDjangoError, fetchImpl: async (url, init) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null
    requests.push({ path, method: init.method, body })
    const match = /^\/api\/v1\/(leads|customers)\/(?:([^/]+)\/)?$/.exec(path)
    assert.ok(match, 'No fabricated API path: ' + path)
    const [, kind, id] = match, list = rows[kind]
    if (init.method === 'POST') {
      const value = { ...(kind === 'leads' ? prospect : customer), ...body }; list.push(value)
      if (options.postThenFail) { options.postThenFail--; return new Response('untrusted backend failure', { status: 500 }) }
      return envelope(value, 201)
    }
    if (!id) return envelope({ count: list.length, results: list, next: null, previous: null })
    const found = list.find((row) => row.id.toLowerCase() === decodeURIComponent(id).toLowerCase())
    if (!found) return new Response('{}', { status: 404 })
    if (init.method === 'PATCH') Object.assign(found, body)
    return envelope(options.wrongId ? { ...found, id: otherId } : found)
  } })
  return { client, requests, rows, options }
}
function local() {
  let actor = identity()
  const saved = new Map(), config = { organizationId: 'org-a', getIdentity: () => actor, now, storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) } }
  return { store: createDemoSalesStore(config), journey: createJourneyStore(config), config, saved, getActor: () => actor, setActor: (value) => { actor = value } }
}

test('retrieve and update reject mismatched record IDs instead of reporting the wrong customer/prospect', async () => {
  for (const kind of ['customers', 'leads']) {
    const ctx = fixture({ wrongId: true }), record = kind === 'customers' ? customer : prospect
    ctx.rows[kind].push(structuredClone(record))
    const service = createRecordsService(ctx.client, kind)
    await assert.rejects(service.retrieve(record.id), { kind: 'invalid-response' })
    await assert.rejects(service.update(record.id, { name: 'Changed' }), { kind: 'invalid-response' })
    assert.equal(ctx.requests.length, 2)
  }
})

test('UUID identity checks accept canonical server casing without conflating different records', async () => {
  const ctx = fixture(); ctx.rows.customers.push(structuredClone(customer))
  assert.equal((await createRecordsService(ctx.client, 'customers').retrieve(customerId.toUpperCase())).id, customerId)
})

test('unrelated customer edits cannot overwrite newer server notes or contact fields', async () => {
  const ctx = fixture(); ctx.rows.customers.push(structuredClone(customer))
  const service = createRecordsService(ctx.client, 'customers'), original = await service.retrieve(customerId)
  const values = { ...recordValues('customers', original), phone: '9000000999' }
  ctx.rows.customers[0].notes = 'Newer note from another employee'
  ctx.rows.customers[0].company_name = 'Newer company'
  const updated = await createRecordMutation('customers', service, original).submit(values)
  assert.deepEqual(ctx.requests.at(-1).body, { phone: '9000000999' })
  assert.equal(updated.notes, 'Newer note from another employee'); assert.equal(updated.company_name, 'Newer company')
})

test('selective prospect PATCH preserves status, assignment and customer unless explicitly edited', () => {
  const record = { ...prospect, customer: customerId, assigned_to: otherId }, values = recordValues('leads', record)
  assert.deepEqual(recordMutationValues('leads', { ...values, source: 'Website' }, record), { source: 'Website' })
  assert.deepEqual(recordMutationValues('leads', { ...values, customer: '', assigned_to: '' }, record), { customer: '', assigned_to: '' })
  assert.deepEqual(recordMutationValues('customers', { ...recordValues('customers', customer), notes: '' }, customer), { notes: '' })
  assert.deepEqual(recordMutationValues('leads', values, record), {})
})

test('a server failure after successful creation blocks repeat POST from the same editor', async () => {
  for (const kind of ['customers', 'leads']) {
    const ctx = fixture({ postThenFail: 1 }), service = createRecordsService(ctx.client, kind), mutation = createRecordMutation(kind, service)
    const values = { ...recordValues(kind), name: 'Fictional create' }
    await assert.rejects(mutation.submit(values), RecordWriteUncertainError)
    assert.equal(mutation.isUncertain(), true)
    await assert.rejects(mutation.submit({ ...values, name: 'Changed form text' }), RecordWriteUncertainError)
    assert.equal(ctx.rows[kind].length, 1); assert.equal(ctx.requests.length, 1)
    assert.equal((await service.list(1, '')).count, 1)
  }
})

test('uncertain outcomes include network, timeout, invalid responses, server failures and dispatched aborts', () => {
  for (const error of [new ApiError('network', ''), new ApiError('timeout', ''), new ApiError('invalid-response', ''), new ApiError('http', '', { status: 500 }), new ApiError('http', '', { status: 408 }), new DOMException('Cancelled after dispatch', 'AbortError'), new Error('private diagnostic')]) assert.equal(uncertainCreate(error), true)
  for (const error of [new ApiError('configuration', ''), new ApiError('invalid-request', ''), new ApiError('http', '', { status: 400 }), new ApiError('http', '', { status: 403 })]) assert.equal(uncertainCreate(error), false)
  assert.doesNotMatch(new RecordWriteUncertainError().message, /private diagnostic/)
})

test('definitive validation failure remains editable and retryable without fabricated save success', async () => {
  let attempts = 0
  const mutation = createRecordMutation('customers', { create: async () => { if (++attempts === 1) throw new ApiError('http', 'Validation rejected', { status: 400 }); return customer } })
  await assert.rejects(mutation.submit({ name: '' }), { status: 400 })
  assert.equal(mutation.isUncertain(), false)
  assert.equal((await mutation.submit({ name: customer.name })).id, customerId)
})

test('pre-dispatch cancellation sends nothing and does not poison a creation editor', async () => {
  let attempts = 0
  const mutation = createRecordMutation('customers', { create: async () => { attempts++; return customer } }), controller = new AbortController()
  controller.abort()
  await assert.rejects(mutation.submit({ name: customer.name }, { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(attempts, 0); assert.equal(mutation.isUncertain(), false)
  await mutation.submit({ name: customer.name }); assert.equal(attempts, 1)
})

test('dispatched creation cancellation blocks a second attempt while editing remains an ID-bound PATCH', async () => {
  let attempts = 0
  const creation = createRecordMutation('customers', { create: async () => { attempts++; throw new DOMException('Cancelled', 'AbortError') } })
  await assert.rejects(creation.submit({ name: customer.name }), RecordWriteUncertainError)
  await assert.rejects(creation.submit({ name: customer.name }), RecordWriteUncertainError)
  assert.equal(attempts, 1)
  const ctx = fixture(); ctx.rows.customers.push(structuredClone(customer))
  await createRecordMutation('customers', createRecordsService(ctx.client, 'customers'), customer).submit({ ...recordValues('customers', customer), name: 'Edited name' })
  assert.equal(ctx.requests[0].method, 'PATCH'); assert.equal(ctx.requests[0].path, '/api/v1/customers/' + customerId + '/')
})

test('parallel creation attempts are rejected before another server operation', async () => {
  let release, attempts = 0
  const gate = new Promise((resolve) => { release = resolve }), mutation = createRecordMutation('customers', { create: async () => { attempts++; await gate; return customer } })
  const first = mutation.submit({ name: customer.name })
  await assert.rejects(mutation.submit({ name: customer.name }), { kind: 'invalid-request' })
  release(); await first; assert.equal(attempts, 1)
})

test('wrong-record responses cannot complete a conversion or change booking/customer references', async () => {
  const api = fixture({ wrongId: true }), ctx = local(); api.rows.leads.push(structuredClone(prospect)); api.rows.customers.push(structuredClone(customer))
  await ctx.store.createBooking({ customer: prospect.name, prospectId, confirmed: true, title: 'Service', amount: '1000', date: '2026-11-01', notes: '' }, 'booking')
  const service = createConversionService({ client: api.client, financial: ctx.store, journey: ctx.journey, getIdentity: ctx.getActor })
  await assert.rejects(service.convert(prospectId, 'booking', { existingId: customerId }), { kind: 'invalid-response' })
  assert.equal(ctx.store.getSnapshot().data.bookings[0].customerId, null)
  assert.equal(ctx.journey.getSnapshot().data.links.length, 0)
  assert.equal(api.requests.some((request) => request.method === 'PATCH' || request.method === 'POST'), false)
})

test('follow-up totals retain chronological/tie semantics without changing historical notes', () => {
  const data = { version: 1, organizationId: 'org-a', attempts: [], links: [], interactions: [
    { id: 'a', prospectId, at: '2026-11-01T10:00Z', createdAt: stamp, nextDate: '2026-11-14', notes: 'First' },
    { id: 'b', prospectId, at: '2026-11-02T10:00Z', createdAt: stamp, nextDate: '2026-11-15', notes: 'Second' },
    { id: 'c', prospectId, at: '2026-11-02T10:00Z', createdAt: stamp, nextDate: '2026-11-20', notes: 'Latest tie' },
    { id: 'd', prospectId: otherId, at: '2026-11-01T10:00Z', createdAt: stamp, nextDate: '2026-11-14', notes: 'Other' },
  ] }
  const before = JSON.stringify(data)
  assert.equal(prospectInteractions(data, prospectId)[0].id, 'c')
  assert.deepEqual(followUpTotals(data, identity(), '2026-11-15'), { due: 0, overdue: 1 })
  assert.equal(JSON.stringify(data), before)
})

test('large follow-up histories are scanned linearly rather than once per prospect', () => {
  let reads = 0
  const interactions = Array.from({ length: 1000 }, (_, index) => ({ get prospectId() { reads++; return String(index) }, at: stamp, createdAt: stamp, nextDate: '2026-11-15' }))
  assert.deepEqual(followUpTotals({ organizationId: 'org-a', interactions }, identity(), '2026-11-15'), { due: 1000, overdue: 0 })
  assert.ok(reads <= interactions.length * 4, 'selector must not rescan all interactions for every prospect')
})

test('frontend simulated-contract workflow preserves IDs from prospect CRUD through Accounts and CEO projections', async () => {
  const api = fixture(), ctx = local(), leads = createRecordsService(api.client, 'leads')
  const created = await createRecordMutation('leads', leads).submit({ ...recordValues('leads'), name: prospect.name, email: prospect.email, phone: prospect.phone })
  assert.equal((await leads.list(1, '')).count, 1)
  await createRecordMutation('leads', leads, created).submit({ ...recordValues('leads', created), status: 'qualified' })
  for (let index = 1; index <= 4; index++) await ctx.journey.addInteraction(created.id, { at: `2026-11-0${index}T10:00Z`, method: 'call', response: 'Fictional response ' + index, outcome: 'follow-up', notes: 'Preserved note ' + index, nextDate: '2026-11-15' }, 'call-' + index)
  await ctx.store.createBooking({ customer: prospect.name, prospectId: created.id, confirmed: true, title: 'Fictional service', amount: '1000', date: '2026-11-01', notes: '' }, 'booking')
  const conversion = createConversionService({ client: api.client, financial: ctx.store, journey: ctx.journey, getIdentity: ctx.getActor })
  const linked = await conversion.convert(created.id, 'booking', { customer: { name: customer.name, email: customer.email, phone: customer.phone } })
  assert.equal((await leads.retrieve(created.id)).customer, linked.id)
  for (const [method, amount, reference] of [['cash', '200', ''], ['upi', '300', 'FICTIONAL-UPI-QA'], ['online', '100', 'FICTIONAL-ONLINE-QA']]) await ctx.store.recordPayment({ bookingId: 'booking', amount, method, reference, date: '2026-11-01', notes: '' }, method)
  await ctx.store.submitToAccounts('booking')
  const submitted = ctx.store.getSnapshot().data.audit.length
  await assert.rejects(ctx.store.submitToAccounts('booking'), /no new payments/)
  assert.equal(ctx.store.getSnapshot().data.audit.length, submitted)
  ctx.setActor({ ...identity('ceo'), user: identity('sales').user })
  await assert.rejects(ctx.store.decidePayment('cash', { outcome: 'verified', reason: '' }), /recorded or submitted/)
  ctx.setActor(identity('accounts'))
  await assert.rejects(ctx.store.decidePayment('upi', { outcome: 'rejected', reason: ' ' }), /reason/)
  await ctx.store.decidePayment('cash', { outcome: 'verified', reason: '' })
  await ctx.store.decidePayment('upi', { outcome: 'rejected', reason: 'Fictional mismatch' })
  await assert.rejects(ctx.store.decidePayment('cash', { outcome: 'rejected', reason: 'Repeat' }), /Completed decisions/)
  const data = ctx.store.getSnapshot().data, totals = selectCeoWorkflow(data, identity('ceo'))
  assert.equal(totals.verifiedPaise, 20000); assert.equal(totals.outstandingPaise, 80000)
  assert.equal(bookingSummary(data.bookings[0], data.payments).remainingPaise, 70000)
  assert.equal(customerTransactions(data, identity(), linked.id).payments.length, 3)
  assert.equal(customerTransactions(data, identity('sales', 'org-b'), linked.id), null)
  assert.equal(ctx.journey.getSnapshot().data.interactions[0].notes, 'Preserved note 1')
  let invoice = await ctx.store.createInvoice({ bookingId: 'booking', date: '2026-11-01', dueDate: '2026-11-14', notes: '' }, 'invoice')
  invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
  ctx.setActor(identity('ceo')); await ctx.store.transitionInvoice(invoice.id, 'issued', '', 2)
  assert.equal(selectReceivables(ctx.store.getSnapshot().data, identity('accounts'), '2026-11-15').outstandingPaise, 80000)
  const before = ctx.saved.get(ctx.store.key), reloaded = createDemoSalesStore(ctx.config)
  assert.equal(reloaded.getSnapshot().data.payments.find((payment) => payment.id === 'upi').decision.reason, 'Fictional mismatch')
  assert.equal(ctx.saved.get(ctx.store.key), before)
  assert.equal(createJourneyStore(ctx.config).getSnapshot().data.interactions.length, 4)
  assert.equal(api.requests.some((request) => /deals|payments|invoices/.test(request.path)), false)
})

test('mocked auth/session verification keeps role homes, safe dashboard redirects and demo persistence distinct', async () => {
  const ctx = local(); await ctx.store.createBooking({ customer: 'Fictional', title: 'Service', amount: '1000', date: '2026-11-01', notes: '' }, 'booking')
  const before = ctx.saved.get(ctx.store.key)
  for (const role of ['sales', 'accounts', 'ceo']) {
    const auth = { login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }), me: async () => identity(role) }
    const session = createDjangoSession(auth, { request: async () => { throw new ApiError('network', 'Offline fixture') } })
    await session.signIn({ email: identity(role).user.email, password: 'synthetic' })
    assert.equal(liveDestination(session.getSnapshot().identity, '/live/dashboard'), liveHome(identity(role)))
    await assert.rejects(session.client.request({ method: 'GET', path: '/api/v1/customers/' }, (value) => value), { kind: 'network' })
    session.signOut(); assert.equal(session.getSnapshot().identity, null)
    assert.equal(ctx.saved.get(ctx.store.key), before)
  }
})
