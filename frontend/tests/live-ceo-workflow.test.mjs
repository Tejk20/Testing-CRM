import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemoSalesStore, demoStorageKey } from '../src/features/sales/workflow/store.ts'
import { activityDrilldown, bookingDrilldown, canViewCeoWorkflow, paymentDrilldown, selectCeoWorkflow } from '../src/features/dashboard/live/workflowOverview.ts'

const identity = (role = 'ceo', org = 'org-a', permissions = ['*:*']) => ({ role, organization: { id: org, name: org }, permissions,
  user: { id: role + '-user', full_name: 'Example ' + role, email: role + '@example.test' } })
const sales = () => identity('sales', 'org-a', ['deals:*', 'leads:*'])
const accounts = () => identity('accounts', 'org-a', ['payments:*', 'approvals:approve'])
const booking = { customer: 'Fictional customer', title: 'Fictional service', amount: '1000', date: '2026-11-10', notes: '' }
const payment = (overrides = {}) => ({ bookingId: 'booking', amount: '200', method: 'cash', date: '2026-11-10', reference: '', notes: '', ...overrides })
const approve = { outcome: 'verified', reason: '' }
const reject = { outcome: 'rejected', reason: 'Fictional evidence mismatch.' }
function setup() {
  const values = new Map()
  let actor = sales()
  let clock = Date.parse('2026-11-10T10:00:00Z')
  const config = { organizationId: 'org-a', getIdentity: () => actor, now: () => new Date(clock += 1000),
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } }
  const store = createDemoSalesStore(config)
  return { store, config, values, actAs: (next) => { actor = next }, overview: () => selectCeoWorkflow(store.getSnapshot().data, actor) }
}
async function mixedWorkflow() {
  const ctx = setup()
  await ctx.store.createBooking(booking, 'booking')
  await ctx.store.createBooking({ ...booking, title: 'Unpaid service', amount: '500' }, 'unpaid')
  await ctx.store.recordPayment(payment(), 'cash')
  await ctx.store.recordPayment(payment({ method: 'upi', amount: '300', reference: 'DEMO-UPI' }), 'upi')
  await ctx.store.recordPayment(payment({ method: 'online', amount: '100', reference: 'DEMO-ONLINE' }), 'online')
  await ctx.store.submitToAccounts('booking')
  ctx.actAs(accounts())
  await ctx.store.decidePayment('cash', approve)
  await ctx.store.decidePayment('upi', reject)
  ctx.actAs(sales())
  await ctx.store.recordPayment(payment({ amount: '100', notes: 'Separate unsubmitted cash receipt' }), 'unsubmitted')
  ctx.actAs(identity())
  return ctx
}

test('only CEOs with both booking and payment read access can see executive workflow records', () => {
  const data = setup().store.getSnapshot().data
  assert.equal(canViewCeoWorkflow(identity()), true)
  assert.equal(canViewCeoWorkflow(identity('ceo', 'org-a', ['deals:read', 'payments:read'])), true)
  for (const actor of [null, ...['sales', 'accounts', 'admin', 'operations'].map((role) => identity(role)),
    identity('ceo', 'org-a', []), identity('ceo', 'org-a', ['deals:read']), identity('ceo', 'org-a', ['payments:read'])]) {
    assert.equal(canViewCeoWorkflow(actor), false)
    assert.equal(selectCeoWorkflow(data, actor), null)
  }
})

test('an empty local organization has genuine zero totals; absent or wrong-organization data yields no figures', () => {
  const ctx = setup()
  ctx.actAs(identity())
  const overview = ctx.overview()
  for (const key of ['bookingCount', 'bookedPaise', 'submittedCount', 'unsubmittedCount', 'pending', 'verified', 'rejected', 'verifiedPaise', 'outstandingPaise', 'unrecordedPaise']) assert.equal(overview[key], 0, key)
  assert.deepEqual(overview.recentActivity, [])
  assert.equal(selectCeoWorkflow(null, identity()), null)
  assert.equal(selectCeoWorkflow(ctx.store.getSnapshot().data, identity('ceo', 'different-org')), null)
})

test('Sales → Accounts → CEO totals distinguish partial receipts, rejected history and outstanding verification', async () => {
  const ctx = await mixedWorkflow()
  const result = ctx.overview()
  assert.equal(result.bookingCount, 2)
  assert.equal(result.bookedPaise, 150000)
  assert.equal(result.submittedCount, 3)
  assert.equal(result.unsubmittedCount, 1)
  assert.equal(result.pending, 1)
  assert.equal(result.verified, 1)
  assert.equal(result.rejected, 1)
  assert.deepEqual(result.amounts, { recorded: 10000, 'pending-accounts': 10000, verified: 20000, rejected: 30000 })
  assert.equal(result.outstandingPaise, 130000)
  assert.equal(result.unrecordedPaise, 110000)
  assert.equal(result.verifiedPaise + result.amounts['pending-accounts'] + result.amounts.recorded + result.unrecordedPaise, result.bookedPaise)
  const row = result.bookings.find((item) => item.id === 'booking')
  assert.equal(row.verifiedPaise, 20000)
  assert.equal(row.outstandingPaise, 80000)
  assert.equal(row.unrecordedPaise, 60000)
  assert.equal(row.status, 'pending-accounts')
})

test('duplicate submissions and terminal decisions do not inflate CEO figures or audit history', async () => {
  const ctx = await mixedWorkflow()
  const before = ctx.overview()
  ctx.actAs(accounts())
  await assert.rejects(ctx.store.decidePayment('cash', approve), /cannot be changed/)
  await assert.rejects(ctx.store.decidePayment('upi', approve), /cannot be changed/)
  ctx.actAs(sales())
  assert.equal(await ctx.store.submitToAccounts('booking'), 1)
  await assert.rejects(ctx.store.submitToAccounts('booking'), /no new payments/)
  ctx.actAs(identity())
  const after = ctx.overview()
  assert.equal(after.verifiedPaise, before.verifiedPaise)
  assert.equal(after.rejected, before.rejected)
  assert.equal(after.submittedCount, before.submittedCount + 1)
  assert.equal(after.pending, before.pending + 1)
})

test('replacement receipts can finish a partial booking without counting the historical rejection twice', async () => {
  const ctx = await mixedWorkflow()
  ctx.actAs(sales())
  await ctx.store.recordPayment(payment({ method: 'upi', amount: '600', reference: 'DEMO-REPLACEMENT' }), 'replacement')
  await ctx.store.submitToAccounts('booking')
  ctx.actAs(accounts())
  for (const id of ['online', 'unsubmitted', 'replacement']) await ctx.store.decidePayment(id, approve)
  ctx.actAs(identity())
  const result = ctx.overview()
  assert.equal(result.verifiedPaise, 100000)
  assert.equal(result.outstandingPaise, 50000)
  assert.equal(result.unrecordedPaise, 50000)
  assert.equal(result.rejected, 1)
  assert.equal(result.submittedCount, 5)
  assert.equal(result.bookings.find((item) => item.id === 'booking').status, 'verified')
})

test('viewing the projection writes nothing and refresh restores the same organization-specific totals', async () => {
  const ctx = await mixedWorkflow()
  const serialized = ctx.config.storage.getItem(ctx.store.key)
  const result = ctx.overview()
  const restored = createDemoSalesStore(ctx.config)
  assert.deepEqual(selectCeoWorkflow(restored.getSnapshot().data, identity()), result)
  assert.equal(ctx.config.storage.getItem(ctx.store.key), serialized)
  const other = createDemoSalesStore({ ...ctx.config, organizationId: 'other-org', getIdentity: () => identity('ceo', 'other-org') })
  assert.equal(selectCeoWorkflow(other.getSnapshot().data, identity('ceo', 'other-org')).bookingCount, 0)
  assert.notEqual(other.key, ctx.store.key)
  ctx.actAs(accounts())
  assert.equal(ctx.overview(), null)
  ctx.actAs(identity('ceo', 'other-org'))
  assert.equal(ctx.overview(), null)
})

test('recent activity is bounded, ordered newest first, correlated to current receipt status and keeps reasons/actors', async () => {
  const ctx = await mixedWorkflow()
  const before = JSON.stringify(ctx.store.getSnapshot().data)
  const events = ctx.overview().recentActivity
  assert.equal(events.length, 8)
  assert.equal(events[0].action, 'payment-recorded')
  assert.equal(events[0].paymentStatus, 'recorded')
  const rejection = events.find((event) => event.action === 'payment-rejected')
  assert.equal(rejection.reason, reject.reason)
  assert.equal(rejection.by.role, 'accounts')
  assert.equal(rejection.bookingTitle, booking.title)
  assert.equal(rejection.amountPaise, 30000)
  for (let i = 1; i < events.length; i++) assert.ok(Date.parse(events[i - 1].at) >= Date.parse(events[i].at))
  events[0].by.name = 'Caller changed its copy'
  assert.equal(JSON.stringify(ctx.store.getSnapshot().data), before)
})

test('drill-down URLs use existing routes and route unsubmitted receipt events to Sales', () => {
  assert.equal(bookingDrilldown('book & one'), '/live/sales?booking=book+%26+one')
  assert.equal(paymentDrilldown('pay?one', 'rejected'), '/live/finance?payment=pay%3Fone&status=rejected')
  for (const status of ['pending-accounts', 'verified', 'rejected']) assert.equal(activityDrilldown({ bookingId: 'b', paymentId: 'p', paymentStatus: status }), '/live/finance?payment=p&status=' + status)
  assert.equal(activityDrilldown({ bookingId: 'b', paymentId: 'p', paymentStatus: 'recorded' }), '/live/sales?booking=b')
  assert.equal(activityDrilldown({ bookingId: 'b', paymentId: null, paymentStatus: null }), '/live/sales?booking=b')
})

test('corrupt or blocked storage remains an unavailable snapshot rather than a zero-valued overview', () => {
  const ctx = setup()
  ctx.actAs(identity())
  ctx.values.set(demoStorageKey('org-a'), '{invalid-json')
  ctx.store.reload()
  assert.ok(ctx.store.getSnapshot().error)
  assert.equal(ctx.overview(), null)
  assert.equal(ctx.config.storage.getItem(ctx.store.key), '{invalid-json')
  const blocked = createDemoSalesStore({ ...ctx.config, storage: { getItem() { throw new Error('Blocked') }, setItem() { throw new Error('Blocked') } } })
  assert.ok(blocked.getSnapshot().error)
  assert.equal(selectCeoWorkflow(blocked.getSnapshot().data, identity()), null)
})
