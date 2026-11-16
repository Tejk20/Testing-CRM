import assert from 'node:assert/strict'
import test from 'node:test'
import { createCeoCrmService, consistentPipeline, leadStatusDrilldown } from '../src/features/dashboard/live/crmMetrics.ts'
import { resolveCeoPeriod, selectCeoPerformance } from '../src/features/dashboard/live/ceoPerformance.ts'
import { createDemoSalesStore } from '../src/features/sales/workflow/store.ts'
import { selectReceivables } from '../src/features/finance/invoices/model.ts'
import { selectCeoWorkflow } from '../src/features/dashboard/live/workflowOverview.ts'
import { createApiClient } from '../src/lib/api/client.ts'
import { ApiError } from '../src/lib/api/errors.ts'

const identity = (role = 'ceo', org = 'org-a', permissions = ['*:*'], userId = role + '-a') => ({ role, organization: { id: org, name: org }, permissions,
  user: { id: userId, email: userId + '@example.test', full_name: userId } })
const sales = () => identity('sales', 'org-a', ['deals:*', 'leads:*'])
const accounts = (id = 'accounts-a') => identity('accounts', 'org-a', ['invoices:*', 'payments:*', 'approvals:approve'], id)
const counts = { new: 30, contacted: 20, qualified: 10, won: 8, lost: 2 }
const page = (count) => ({ success: true, data: { count, next: null, previous: null, results: [] } })
function crmClient(overrides = {}) {
  const calls = []
  const client = { async request(request, decode, options) {
    calls.push(request); options?.signal?.throwIfAborted()
    const kind = request.path === '/api/v1/customers/' ? 'customers' : request.query.status || 'leads'
    const value = Object.hasOwn(overrides, kind) ? overrides[kind] : kind === 'customers' ? 120 : kind === 'leads' ? 70 : counts[kind]
    if (value instanceof Error) throw value
    return decode(page(value))
  } }
  return { client, calls }
}

test('CEO CRM counts use the seven confirmed GET list/status contracts, not page lengths or invented aggregates', async () => {
  const { client, calls } = crmClient()
  const result = await createCeoCrmService(client).load(identity())
  assert.equal(result.customers.value, 120)
  assert.equal(result.leads.value, 70)
  assert.deepEqual(result.pipeline.value, counts)
  assert.equal(consistentPipeline(result), true)
  assert.equal(calls.length, 7)
  assert.ok(calls.every((call) => call.method === 'GET' && ['/api/v1/leads/', '/api/v1/customers/'].includes(call.path)))
  assert.ok(calls.every((call) => Object.keys(call.query).every((key) => ['page', 'page_size', 'status'].includes(key))))
  assert.ok(calls.every((call) => call.query.page_size === 1))
  assert.deepEqual(calls.filter((call) => call.query.status).map((call) => call.query.status).sort(), Object.keys(counts).sort())
  assert.equal(result.organizationId, 'org-a')
  assert.equal(result.userId, 'ceo-a')
})

test('CRM requests use the existing HTTP client origin and supported query names only', async () => {
  const calls = []
  const client = createApiClient({ baseUrl: 'https://django.example.test', fetchImpl: async (url) => {
    calls.push(String(url)); const parsed = new URL(url)
    const count = parsed.pathname.includes('customers') ? 120 : parsed.searchParams.get('status') ? counts[parsed.searchParams.get('status')] : 70
    return new Response(JSON.stringify(page(count)), { status: 200, headers: { 'Content-Type': 'application/json' } })
  } })
  const result = await createCeoCrmService(client).load(identity())
  assert.equal(consistentPipeline(result), true)
  assert.equal(calls.length, 7)
  assert.ok(calls.every((url) => url.startsWith('https://django.example.test/api/v1/')))
  assert.ok(calls.every((url) => !/organization_id|period|from=|to=|analytics/.test(url)))
})

test('non-CEO and absent resource capabilities produce restricted metrics without sending requests', async () => {
  for (const role of ['sales', 'accounts', 'operations', 'admin']) {
    const { client, calls } = crmClient()
    const result = await createCeoCrmService(client).load(identity(role))
    assert.equal(calls.length, 0)
    assert.equal(result.customers.state, 'restricted')
    assert.equal(result.pipeline.value, null)
  }
  const { client, calls } = crmClient()
  const result = await createCeoCrmService(client).load(identity('ceo', 'org-a', ['customers:read']))
  assert.equal(calls.length, 1)
  assert.equal(result.customers.value, 120)
  assert.equal(result.leads.state, 'restricted')
  assert.equal(result.leads.message, 'Current CEO and prospect-read access is required.')
})

test('customer and lead failures remain independent and never fall back to demo or zero', async () => {
  const { client } = crmClient({ customers: new ApiError('network', 'offline') })
  const result = await createCeoCrmService(client).load(identity())
  assert.equal(result.customers.state, 'error')
  assert.equal(result.customers.value, null)
  assert.equal(result.leads.value, 70)
  assert.equal(consistentPipeline(result), true)
})

test('a failed status response suppresses pipeline-derived KPIs while preserving a real total', async () => {
  const { client } = crmClient({ won: new ApiError('http', 'forbidden', { status: 403 }) })
  const result = await createCeoCrmService(client).load(identity())
  assert.equal(result.leads.value, 70)
  assert.equal(result.pipeline.state, 'error')
  assert.equal(result.pipeline.value, null)
  assert.equal(consistentPipeline(result), false)
})

test('non-atomic live counts are flagged instead of displaying a falsely reconciled pipeline', async () => {
  const { client } = crmClient({ leads: 71 })
  const result = await createCeoCrmService(client).load(identity())
  assert.equal(result.leads.value, 71)
  assert.equal(result.pipeline.value.won, 8)
  assert.equal(consistentPipeline(result), false)
})

test('invalid count metadata and cancelled requests cannot become successful CRM snapshots', async () => {
  const { client } = crmClient({ customers: -1 })
  const result = await createCeoCrmService(client).load(identity())
  assert.equal(result.customers.state, 'error')
  const controller = new AbortController(); controller.abort()
  const fresh = crmClient()
  await assert.rejects(createCeoCrmService(fresh.client).load(identity(), { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(fresh.calls.length, 0)
})

test('lead status drill-down uses the existing supported status filter', () => {
  for (const status of Object.keys(counts)) assert.equal(leadStatusDrilldown(status), '/live/sales/leads?status=' + status)
})

test('period presets include correct calendar and year boundaries without server date parameters', () => {
  const values = { period: 'all', from: '', to: '' }
  assert.deepEqual(resolveCeoPeriod(values, '2026-11-11').range, { from: null, to: null })
  assert.deepEqual(resolveCeoPeriod({ ...values, period: 'this-month' }, '2026-11-11').range, { from: '2026-11-01', to: '2026-11-11' })
  assert.deepEqual(resolveCeoPeriod({ ...values, period: 'last-month' }, '2028-03-10').range, { from: '2028-02-01', to: '2028-02-29' })
  assert.deepEqual(resolveCeoPeriod({ ...values, period: 'last-month' }, '2027-01-02').range, { from: '2026-12-01', to: '2026-12-31' })
  const days = resolveCeoPeriod({ ...values, period: '90-days' }, '2026-11-11').range
  assert.equal((Date.parse(days.to) - Date.parse(days.from)) / 86400000 + 1, 90)
})

test('custom periods validate calendar dates and ordering; invalid periods remain unavailable', () => {
  assert.deepEqual(resolveCeoPeriod({ period: 'custom', from: '2026-11-11', to: '2026-11-11' }, '2026-11-11').range, { from: '2026-11-11', to: '2026-11-11' })
  for (const input of [{ period: 'custom', from: '2026-02-30', to: '2026-11-11' }, { period: 'custom', from: '2026-11-12', to: '2026-11-11' }, { period: 'custom', from: '', to: '' }, { period: 'invented', from: '', to: '' }]) assert.equal(resolveCeoPeriod(input, '2026-11-11').range, null)
})

const all = { from: null, to: null }
async function workflow() {
  let user = sales()
  const values = new Map()
  const config = { organizationId: 'org-a', getIdentity: () => user, now: () => new Date('2026-11-11T12:00:00Z'), storage: {
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  } }
  const store = createDemoSalesStore(config)
  await store.createBooking({ customer: 'Fictional customer', title: 'Service A', amount: '1000', date: '2026-10-15', notes: '' }, 'booking-a')
  await store.createBooking({ customer: 'Fictional customer', title: 'Service B', amount: '500', date: '2026-11-01', notes: '' }, 'booking-b')
  const payment = (amount, method, reference = '') => ({ bookingId: 'booking-a', amount, method, reference, date: '2026-10-20', notes: '' })
  for (const [amount, method, ref] of [['200', 'cash', ''], ['300', 'upi', 'TEST-CEO-UPI'], ['100', 'online', 'TEST-CEO-ONLINE']]) await store.recordPayment(payment(amount, method, ref), method)
  await store.submitToAccounts('booking-a')
  user = accounts()
  await store.decidePayment('cash', { outcome: 'verified', reason: '' })
  await store.decidePayment('upi', { outcome: 'rejected', reason: 'Fictional mismatch' })
  let invoice = await store.createInvoice({ bookingId: 'booking-a', date: '2026-11-01', dueDate: '2026-11-05', notes: '' }, 'invoice-a')
  invoice = await store.transitionInvoice(invoice.id, 'prepared', '', 1)
  user = accounts('accounts-b')
  await store.transitionInvoice(invoice.id, 'issued', '', 2)
  user = identity()
  return { store, config, values, setUser: (next) => { user = next }, performance: (range = all) => selectCeoPerformance(store.getSnapshot().data, user, range, '2026-11-11') }
}

test('CEO invoice receivables exactly reuse Phase 2 calculations and remain separate from booking outstanding', async () => {
  const ctx = await workflow()
  const result = ctx.performance()
  const data = ctx.store.getSnapshot().data
  const finance = selectReceivables(data, identity(), '2026-11-11')
  assert.equal(result.source, 'demo')
  assert.equal(result.bookedPaise, 150000)
  assert.equal(result.collectedPaise, 20000)
  assert.equal(result.receivables.issuedPaise, 100000)
  assert.equal(result.receivables.outstandingPaise, finance.outstandingPaise)
  assert.equal(result.receivables.outstandingPaise, 80000)
  assert.equal(result.receivables.overduePaise, 80000)
  assert.equal(selectCeoWorkflow(data, identity()).outstandingPaise, 130000)
  assert.deepEqual(result.invoiceCounts, { draft: 0, prepared: 0, issued: 1, cancelled: 0 })
  assert.equal('revenue' in result, false)
  assert.equal('profit' in result, false)
})

test('period bookings use booking dates; collections use final verification dates, not receipt or booking dates', async () => {
  const ctx = await workflow()
  const october = ctx.performance({ from: '2026-10-01', to: '2026-10-31' })
  assert.equal(october.bookedPaise, 100000)
  assert.equal(october.collectedPaise, 0)
  const november = ctx.performance({ from: '2026-11-01', to: '2026-11-30' })
  assert.equal(november.bookedPaise, 50000)
  assert.equal(november.collectedPaise, 20000)
  assert.equal(november.collectionCount, 1)
  assert.equal(november.receivables.outstandingPaise, october.receivables.outstandingPaise)
})

test('pending and rejected receipts never count as collections or inflate monthly verified amounts', async () => {
  const ctx = await workflow()
  const result = ctx.performance()
  assert.equal(result.collectionCount, 1)
  assert.equal(result.collectedPaise, 20000)
  assert.equal(result.series.reduce((sum, row) => sum + row.collectedPaise, 0), 20000)
  assert.equal(result.series.reduce((sum, row) => sum + row.bookedPaise, 0), 150000)
})

test('date ranges are inclusive and empty activity is distinct from missing data/current balances', async () => {
  const ctx = await workflow()
  const exact = ctx.performance({ from: '2026-11-11', to: '2026-11-11' })
  assert.equal(exact.bookedPaise, 0)
  assert.equal(exact.collectedPaise, 20000)
  const empty = ctx.performance({ from: '2025-01-01', to: '2025-01-31' })
  assert.equal(empty.bookingCount, 0)
  assert.equal(empty.collectedPaise, 0)
  assert.deepEqual(empty.series, [])
  assert.equal(empty.receivables.outstandingPaise, 80000)
  assert.equal(selectCeoPerformance(null, identity(), all, '2026-11-11'), null)
})

test('period projection rejects tenant mismatch, non-CEO roles, missing workflow permissions and malformed ranges', async () => {
  const ctx = await workflow()
  const data = ctx.store.getSnapshot().data
  for (const user of [null, identity('ceo', 'org-b'), identity('sales'), identity('accounts'), identity('admin'), identity('operations'), identity('ceo', 'org-a', ['deals:read']), identity('ceo', 'org-a', ['payments:read'])]) assert.equal(selectCeoPerformance(data, user, all, '2026-11-11'), null)
  for (const range of [{ from: 'bad', to: '2026-11-11' }, { from: '2026-11-12', to: '2026-11-11' }, { from: null, to: '2026-11-11' }]) assert.equal(selectCeoPerformance(data, identity(), range, '2026-11-11'), null)
})

test('CEO without invoice-read still sees permitted collection activity but receives no invoice financial details', async () => {
  const ctx = await workflow()
  const result = selectCeoPerformance(ctx.store.getSnapshot().data, identity('ceo', 'org-a', ['deals:read', 'payments:read']), all, '2026-11-11')
  assert.equal(result.collectedPaise, 20000)
  assert.equal(result.receivables, null)
  assert.equal(result.invoiceCounts, null)
})

test('monthly series is chronological with no interpolated history and the chart limit does not truncate KPI totals', async () => {
  const ctx = await workflow()
  ctx.setUser(sales())
  for (let month = 1; month <= 12; month++) await ctx.store.createBooking({ customer: 'Other test customer', title: 'Month ' + month, amount: '1', date: `2025-${String(month).padStart(2, '0')}-01`, notes: '' }, 'history-' + month)
  ctx.setUser(identity())
  const result = ctx.performance()
  assert.equal(result.totalMonths, 14)
  assert.equal(result.series.length, 12)
  assert.deepEqual(result.series.map((row) => row.month), [...result.series.map((row) => row.month)].sort())
  assert.ok(!result.series.some((row) => row.month === '2026-01'))
  assert.equal(result.bookedPaise, 151200)
  assert.ok(result.series.reduce((sum, row) => sum + row.bookedPaise, 0) < result.bookedPaise)
})

test('viewing CEO metrics does not write storage or mutate payment, invoice, booking or prior overview values', async () => {
  const ctx = await workflow()
  const raw = ctx.config.storage.getItem(ctx.store.key)
  const before = structuredClone(ctx.store.getSnapshot().data)
  const previous = selectCeoWorkflow(before, identity())
  ctx.performance(); ctx.performance({ from: '2026-10-01', to: '2026-10-31' })
  assert.equal(ctx.config.storage.getItem(ctx.store.key), raw)
  assert.deepEqual(ctx.store.getSnapshot().data, before)
  assert.deepEqual(selectCeoWorkflow(ctx.store.getSnapshot().data, identity()), previous)
  const restored = createDemoSalesStore(ctx.config)
  assert.deepEqual(selectCeoPerformance(restored.getSnapshot().data, identity(), all, '2026-11-11'), ctx.performance())
})

test('a genuinely empty organization has zero demo activity and no guessed analytics history', () => {
  const store = createDemoSalesStore({ organizationId: 'empty', getIdentity: () => identity('ceo', 'empty'), storage: { getItem: () => null, setItem: () => assert.fail('read only') } })
  const result = selectCeoPerformance(store.getSnapshot().data, identity('ceo', 'empty'), all, '2026-11-11')
  assert.equal(result.bookedPaise, 0)
  assert.equal(result.collectedPaise, 0)
  assert.equal(result.receivables.outstandingPaise, 0)
  assert.deepEqual(result.series, [])
})
