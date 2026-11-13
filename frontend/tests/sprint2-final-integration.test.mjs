import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiClient } from '../src/lib/api/client.ts'
import { decodeDjangoError } from '../src/lib/api/django.ts'
import { createDjangoAuthService } from '../src/features/auth/live/service.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { createRecordsService } from '../src/features/records/service.ts'
import { recordMutationValues, recordValues } from '../src/features/records/fields.ts'
import { createCeoCrmService } from '../src/features/dashboard/live/crmMetrics.ts'
import { selectCeoPerformance } from '../src/features/dashboard/live/ceoPerformance.ts'
import { createDemoSalesStore } from '../src/features/sales/workflow/store.ts'
import { bookingSummary } from '../src/features/sales/workflow/model.ts'
import { liveHome } from '../src/features/auth/live/navigation.ts'

// Synthetic responses for the confirmed HTTP contracts only. No Django process/database is used.
const permissions = { ceo: ['*:*'], sales: ['customers:read', 'customers:create', 'customers:update', 'leads:*', 'deals:*'], accounts: ['customers:read', 'payments:*', 'invoices:*', 'approvals:approve'] }
const identity = (role, org = 'org-a', id = role + '-user') => ({ role, permissions: permissions[role], organization: { id: org, name: org }, user: { id, email: role + '@example.test', full_name: 'Test ' + role } })
const customerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const userId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const time = '2026-11-11T12:00:00Z'
const customer = { id: customerId, name: 'Fictional customer', email: '', phone: '', company_name: '', gst_number: '', address: '', notes: '', created_at: time, updated_at: time }
const lead = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Fictional lead', email: '', phone: '', source: '', status: 'new', estimated_value: '1000.00', customer: customerId, assigned_to: userId, created_at: time, updated_at: time }
const success = (value, status = 200) => Response.json({ success: true, data: value }, { status })
const failure = (status, code) => Response.json({ success: false, error: { code } }, { status })
const bookingValues = { customer: customer.name, customerId, title: 'Fictional service', amount: '1000', date: '2026-11-01', notes: '' }
const all = { from: null, to: null }

async function setup() {
  let current = identity('sales', 'org-a', userId)
  let crmOffline = false
  const requests = []
  const customers = new Map([[customerId, { organizationId: 'org-a', value: structuredClone(customer) }]])
  let savedLead = structuredClone(lead)
  const client = createApiClient({ baseUrl: 'https://contract-fixture.invalid', decodeError: decodeDjangoError, fetchImpl: async (url, init) => {
    const path = url.pathname
    const body = init.body ? JSON.parse(init.body) : null
    requests.push({ path, method: init.method, body })
    if (path === '/api/v1/auth/login/') return success({ requires_org_selection: false, tokens: { access: 'synthetic-access', refresh: 'synthetic-refresh' } })
    assert.equal(init.headers.get('Authorization'), 'Bearer synthetic-access')
    if (path === '/api/v1/auth/me/') return success(current)
    if (crmOffline) throw new TypeError('Synthetic network failure')
    if (path === '/api/v1/customers/' && init.method === 'POST') {
      const value = { ...customer, ...body }
      customers.set(customerId, { organizationId: current.organization.id, value })
      return success(value, 201)
    }
    if (path === '/api/v1/customers/' && init.method === 'GET') {
      const results = [...customers.values()].filter((item) => item.organizationId === current.organization.id).map((item) => item.value)
      return success({ count: results.length, next: null, previous: null, results: results.slice(0, Number(url.searchParams.get('page_size')) || 20) })
    }
    if (path === '/api/v1/customers/' + customerId + '/') {
      const record = customers.get(customerId)
      if (!record || record.organizationId !== current.organization.id) return failure(404, 'NOT_FOUND')
      if (init.method === 'PATCH') Object.assign(record.value, body)
      return success(record.value)
    }
    if (path === '/api/v1/leads/' && init.method === 'POST') { savedLead = { ...savedLead, ...body }; return success(savedLead, 201) }
    if (path === '/api/v1/leads/' + lead.id + '/' && init.method === 'PATCH') { Object.assign(savedLead, body); return success(savedLead) }
    if (path === '/api/v1/leads/' && init.method === 'GET') {
      const status = url.searchParams.get('status')
      const results = current.organization.id === 'org-a' && (!status || status === savedLead.status) ? [savedLead] : []
      return success({ count: results.length, next: null, previous: null, results })
    }
    assert.fail('An unbound HTTP contract was used: ' + init.method + ' ' + path)
  } })
  const session = createDjangoSession(createDjangoAuthService(client), client)
  const signIn = async (value) => { current = value; await session.signIn({ email: value.user.email, password: 'synthetic-test-input' }) }
  await signIn(current)
  const storageValues = new Map()
  const storage = { getItem: (key) => storageValues.get(key) ?? null, setItem: (key, value) => storageValues.set(key, value) }
  const store = createDemoSalesStore({ organizationId: 'org-a', storage, getIdentity: () => session.getSnapshot().accessStatus === 'ready' ? session.getSnapshot().identity : null, now: () => new Date(time) })
  return { session, client, requests, store, storage, storageValues, signIn, setIdentity: (value) => { current = value }, offline: () => { crmOffline = true } }
}

test('confirmed auth/customer/lead adapters compose correctly and preserve relationship edits after the backend merge', async () => {
  const ctx = await setup()
  const customers = createRecordsService(ctx.session.client, 'customers')
  const leads = createRecordsService(ctx.session.client, 'leads')
  const saved = await customers.create({ name: 'Fictional revised customer', email: '', phone: '', notes: '' })
  assert.equal((await customers.retrieve(saved.id)).name, saved.name)
  await customers.update(saved.id, { notes: 'Fictional note', organization: 'forged' })
  const createdLead = await leads.create({ name: lead.name, customer: saved.id, assigned_to: userId })
  const values = { ...recordValues('leads', createdLead), status: 'won' }
  const updated = await leads.update(createdLead.id, recordMutationValues('leads', values, createdLead))
  assert.equal(updated.customer, saved.id)
  assert.equal(updated.assigned_to, userId)
  assert.equal(updated.status, 'won')
  const patch = ctx.requests.findLast((request) => request.path.includes('/leads/') && request.method === 'PATCH')
  assert.equal('customer' in patch.body, false)
  assert.equal('assigned_to' in patch.body, false)
  await ctx.signIn(identity('ceo'))
  const metrics = await createCeoCrmService(ctx.session.client).load(ctx.session.getSnapshot().identity)
  assert.equal(metrics.leads.value, 1)
  assert.equal(metrics.pipeline.value.won, 1)
  assert.equal(metrics.pipeline.value.new, 0)
})

test('Sales to Accounts to CEO demo remains local and never guesses new deal/payment endpoints or server statuses', async () => {
  const ctx = await setup()
  const linked = await createRecordsService(ctx.session.client, 'customers').retrieve(customerId)
  const start = ctx.requests.length
  await ctx.store.createBooking({ ...bookingValues, customer: linked.name, customerId: linked.id }, 'booking')
  for (const [amount, method, reference] of [['200', 'cash', ''], ['300', 'upi', 'TEST-MERGE-UPI'], ['100', 'online', 'TEST-MERGE-ONLINE']]) {
    await ctx.store.recordPayment({ bookingId: 'booking', amount, method, reference, date: '2026-11-01', notes: '' }, method)
  }
  await ctx.store.submitToAccounts('booking')
  assert.equal(ctx.requests.length, start)
  await ctx.signIn(identity('accounts'))
  const reviewStart = ctx.requests.length
  await ctx.store.decidePayment('cash', { outcome: 'verified', reason: '' })
  await ctx.store.decidePayment('upi', { outcome: 'rejected', reason: 'Fictional mismatch' })
  let invoice = await ctx.store.createInvoice({ bookingId: 'booking', date: '2026-11-01', dueDate: '2026-11-05', notes: '' }, 'invoice')
  invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
  assert.equal(ctx.requests.length, reviewStart)
  await ctx.signIn(identity('ceo'))
  const ceoStart = ctx.requests.length
  await ctx.store.transitionInvoice(invoice.id, 'issued', '', 2)
  const data = ctx.store.getSnapshot().data
  const performance = selectCeoPerformance(data, ctx.session.getSnapshot().identity, all, '2026-11-11')
  assert.equal(performance.source, 'demo')
  assert.equal(performance.collectedPaise, 20000)
  assert.equal(performance.receivables.outstandingPaise, 80000)
  assert.equal(bookingSummary(data.bookings[0], data.payments).remainingPaise, 70000)
  assert.equal(ctx.requests.length, ceoStart)
  assert.ok(data.payments.every((payment) => ['recorded', 'pending-accounts', 'verified', 'rejected'].includes(payment.status)))
  assert.doesNotMatch(JSON.stringify(data), /synthetic-access|synthetic-refresh|password/)
})

test('failed live CRM metrics do not consume or replace local financial totals', async () => {
  const ctx = await setup()
  await ctx.store.createBooking(bookingValues, 'booking')
  await ctx.signIn(identity('ceo'))
  const before = ctx.storage.getItem(ctx.store.key)
  ctx.offline()
  const crm = await createCeoCrmService(ctx.session.client).load(ctx.session.getSnapshot().identity)
  assert.equal(crm.customers.state, 'error')
  assert.equal(crm.customers.value, null)
  assert.equal(crm.leads.value, null)
  const demo = selectCeoPerformance(ctx.store.getSnapshot().data, ctx.session.getSnapshot().identity, all, '2026-11-11')
  assert.equal(demo.source, 'demo')
  assert.equal(demo.bookedPaise, 100000)
  assert.equal(ctx.storage.getItem(ctx.store.key), before)
  assert.ok(ctx.requests.every((request) => /^\/api\/v1\/(auth|customers|leads)\//.test(request.path)))
})

test('tenant-unavailable live customer details never fall back to linked demo name snapshots', async () => {
  const ctx = await setup()
  await ctx.store.createBooking(bookingValues, 'booking')
  const stored = ctx.storage.getItem(ctx.store.key)
  await ctx.signIn(identity('ceo', 'org-b'))
  await assert.rejects(createRecordsService(ctx.session.client, 'customers').retrieve(customerId), { status: 404 })
  assert.equal(selectCeoPerformance(ctx.store.getSnapshot().data, ctx.session.getSnapshot().identity, all, '2026-11-11'), null)
  const other = createDemoSalesStore({ organizationId: 'org-b', storage: ctx.storage, getIdentity: () => ctx.session.getSnapshot().identity })
  assert.deepEqual(other.getSnapshot().data.bookings, [])
  assert.deepEqual(other.getSnapshot().data.invoices, [])
  assert.equal(ctx.storage.getItem(ctx.store.key), stored)
})

test('refreshed server role changes remove CEO visibility without converting demo review into a live permission', async () => {
  const ctx = await setup()
  await ctx.store.createBooking(bookingValues, 'booking')
  await ctx.signIn(identity('ceo', 'org-a', userId))
  assert.equal(liveHome(ctx.session.getSnapshot().identity), '/live/dashboard')
  ctx.setIdentity(identity('sales', 'org-a', userId))
  await ctx.session.refreshIdentity()
  const current = ctx.session.getSnapshot().identity
  assert.equal(liveHome(current), '/live/sales')
  assert.equal(selectCeoPerformance(ctx.store.getSnapshot().data, current, all, '2026-11-11'), null)
  const before = ctx.requests.length
  const metrics = await createCeoCrmService(ctx.session.client).load(current)
  assert.equal(metrics.leads.state, 'restricted')
  assert.equal(ctx.requests.length, before)
  await assert.rejects(ctx.store.decidePayment('missing', { outcome: 'verified', reason: '' }), /session/)
})

test('local sign-out blocks both live CRUD requests and demo writes without clearing organization records', async () => {
  const ctx = await setup()
  await ctx.store.createBooking(bookingValues, 'booking')
  const before = ctx.storage.getItem(ctx.store.key)
  const calls = ctx.requests.length
  ctx.session.signOut()
  await assert.rejects(createRecordsService(ctx.session.client, 'customers').count(), { status: 401 })
  await assert.rejects(ctx.store.createBooking(bookingValues, 'blocked'), /session/)
  assert.equal(ctx.requests.length, calls)
  assert.equal(ctx.storage.getItem(ctx.store.key), before)
})
