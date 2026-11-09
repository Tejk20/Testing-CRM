import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemoSalesStore, decodeDemoSales, demoStorageKey } from '../src/features/sales/workflow/store.ts'
import { bookingSummary, parseAmount, validDate, validateBooking, validatePayment, workflowAccess } from '../src/features/sales/workflow/model.ts'
import { canAccessModule } from '../src/features/auth/live/moduleAccess.ts'

const salesperson = (organizationId = 'org-a') => ({
  user: { id: 'sales-user', email: 'sales@example.test', full_name: 'Example Sales' },
  organization: { id: organizationId, name: 'Example Organization' }, role: 'sales',
  permissions: ['deals:*', 'leads:*', 'customers:read'],
})
const booking = { customer: 'Example Customer', title: 'Example Service', amount: '1000.00', date: '2026-11-20', notes: 'Fictional data' }
const payment = (bookingId, overrides = {}) => ({ bookingId, amount: '250.50', method: 'cash', date: '2026-11-09', reference: '', notes: '', ...overrides })
const now = () => new Date('2026-11-09T12:00:00Z')
class MemoryStorage {
  values = new Map()
  getItem(key) { return this.values.get(key) ?? null }
  setItem(key, value) { this.values.set(key, value) }
}
function setup(storage = new MemoryStorage(), initialIdentity = salesperson()) {
  let identity = initialIdentity
  const config = { organizationId: initialIdentity.organization.id, storage, getIdentity: () => identity, now }
  const store = createDemoSalesStore(config)
  return { store, storage, config, setIdentity: (value) => { identity = value } }
}

test('money validation preserves paise and rejects invalid, zero, negative, fractional and oversized input', () => {
  assert.equal(parseAmount('0.10'), 10)
  assert.equal(parseAmount(' 1234.56 '), 123456)
  assert.equal(parseAmount('999999999.99'), 99999999999)
  for (const value of ['', '0', '-1', '+1', '1e3', 'NaN', 'Infinity', '1.001', '1,000', '1000000000', '.50']) {
    assert.equal(parseAmount(value), null, value)
  }
})

test('booking validation checks required fields, actual calendar dates and limits', () => {
  assert.deepEqual(validateBooking(booking), {})
  assert.equal(validDate('2026-02-30'), false)
  assert.equal(validDate('2028-02-29'), true)
  assert.deepEqual(Object.keys(validateBooking({ customer: '', title: ' ', amount: '0', date: 'invalid', notes: 'x'.repeat(2001) })),
    ['customer', 'title', 'amount', 'date', 'notes'])
})

test('the workflow requires existing read/write capabilities and keeps Accounts read-only', () => {
  assert.deepEqual(workflowAccess(salesperson()), { sales: true, create: true, record: true, submit: true, accounts: false })
  const readOnly = { ...salesperson(), permissions: ['deals:read'] }
  assert.deepEqual(workflowAccess(readOnly), { sales: true, create: false, record: false, submit: false, accounts: false })
  const accounts = { ...salesperson(), role: 'accounts', permissions: ['payments:*', 'customers:read'] }
  assert.equal(canAccessModule(accounts, '/sales'), false)
  assert.deepEqual(workflowAccess(accounts), { sales: false, create: false, record: false, submit: false, accounts: true })
  assert.equal(workflowAccess({ ...salesperson(), permissions: ['leads:*'] }).sales, false)
  assert.deepEqual(workflowAccess({ ...salesperson(), role: 'ceo', permissions: ['*:*'] }),
    { sales: true, create: true, record: true, submit: true, accounts: true })
})

test('new organizations start empty and bookings survive a fresh store without storing credentials', async () => {
  const { store, storage, config } = setup()
  assert.deepEqual(store.getSnapshot().data.bookings, [])
  await store.createBooking(booking, 'booking-one')
  const restored = createDemoSalesStore(config)
  const saved = restored.getSnapshot().data.bookings[0]
  assert.equal(saved.customer, booking.customer)
  assert.equal(saved.amountPaise, 100000)
  assert.equal(saved.createdBy, 'sales-user')
  const serialized = storage.getItem(store.key)
  assert.doesNotMatch(serialized, /sales@example|password|refresh|access_token/)
})

test('local storage keys and payload checks isolate organizations', async () => {
  const storage = new MemoryStorage()
  const first = setup(storage, salesperson('org-a'))
  const second = setup(storage, salesperson('org-b'))
  await first.store.createBooking(booking, 'a-booking')
  await second.store.createBooking({ ...booking, customer: 'Different organization' }, 'b-booking')
  assert.notEqual(first.store.key, second.store.key)
  assert.notEqual(demoStorageKey('a:b'), demoStorageKey('a%3Ab'))
  assert.equal(createDemoSalesStore(first.config).getSnapshot().data.bookings[0].customer, booking.customer)
  assert.equal(createDemoSalesStore(second.config).getSnapshot().data.bookings[0].customer, 'Different organization')
  await assert.rejects(second.store.recordPayment(payment('a-booking'), 'cross-org'), /organization/)
  assert.throws(() => decodeDemoSales(storage.getItem(first.store.key), 'org-b'), /unavailable/)
})

test('duplicate booking and payment request IDs are idempotent and cannot be reused for different input', async () => {
  const { store } = setup()
  const results = await Promise.all([store.createBooking(booking, 'same-booking'), store.createBooking(booking, 'same-booking')])
  assert.equal(results[0].id, results[1].id)
  assert.equal(store.getSnapshot().data.bookings.length, 1)
  await assert.rejects(store.createBooking({ ...booking, amount: '2' }, 'same-booking'), /already used/)
  await Promise.all([store.recordPayment(payment('same-booking'), 'same-payment'), store.recordPayment(payment('same-booking'), 'same-payment')])
  assert.equal(store.getSnapshot().data.payments.length, 1)
  await assert.rejects(store.recordPayment(payment('same-booking', { amount: '200' }), 'same-payment'), /already used/)
})

test('Cash, UPI and Online receipts share one booking balance without being marked verified', async () => {
  const { store } = setup()
  const saved = await store.createBooking(booking, 'booking-one')
  await store.recordPayment(payment(saved.id), 'cash')
  await store.recordPayment(payment(saved.id, { method: 'upi', amount: '300', reference: 'UPI-EXAMPLE' }), 'upi')
  await store.recordPayment(payment(saved.id, { method: 'online', amount: '449.50', reference: 'ONLINE-EXAMPLE' }), 'online')
  const state = store.getSnapshot().data
  const summary = bookingSummary(saved, state.payments)
  assert.equal(summary.recordedPaise, 100000)
  assert.equal(summary.remainingPaise, 0)
  assert.equal(summary.status, 'payment-recorded')
  assert.deepEqual(new Set(state.payments.map((item) => item.method)), new Set(['cash', 'upi', 'online']))
  assert.ok(state.payments.every((item) => item.status === 'recorded' && item.submittedAt === null))
})

test('digital references are required and unique across bookings, case and whitespace', async () => {
  const { store } = setup()
  await store.createBooking(booking, 'one')
  await store.createBooking(booking, 'two')
  await assert.rejects(store.recordPayment(payment('one', { method: 'upi' }), 'no-ref'), /reference/)
  await store.recordPayment(payment('one', { method: 'upi', reference: ' Txn-123 ' }), 'digital-one')
  await assert.rejects(store.recordPayment(payment('two', { method: 'online', reference: 'TXN- 123' }), 'digital-two'), /already recorded/)
  assert.equal(store.getSnapshot().data.payments.length, 1)
})

test('overpayments and identical cash receipts are rejected while separate partial receipts are allowed', async () => {
  const { store } = setup()
  await store.createBooking(booking, 'one')
  await store.recordPayment(payment('one', { amount: '600' }), 'first')
  await assert.rejects(store.recordPayment(payment('one', { amount: '500' }), 'overpaid'), /remaining balance/)
  await store.recordPayment(payment('one', { amount: '100' }), 'cash-one')
  await assert.rejects(store.recordPayment(payment('one', { amount: '100' }), 'duplicate-cash'), /identical/)
  await store.recordPayment(payment('one', { amount: '100', notes: 'Second cash receipt' }), 'cash-two')
  assert.equal(bookingSummary(store.getSnapshot().data.bookings[0], store.getSnapshot().data.payments).remainingPaise, 20000)
})

test('concurrent payment submissions recheck the latest balance', async () => {
  const { store } = setup()
  await store.createBooking(booking, 'one')
  const results = await Promise.allSettled([
    store.recordPayment(payment('one', { amount: '700', notes: 'A' }), 'a'),
    store.recordPayment(payment('one', { amount: '700', notes: 'B' }), 'b'),
  ])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(store.getSnapshot().data.payments.length, 1)
})

test('partial receipts can be submitted once; later payments create only new queue entries', async () => {
  const { store, config } = setup()
  const saved = await store.createBooking(booking, 'one')
  await assert.rejects(store.submitToAccounts(saved.id), /no new payments/)
  await store.recordPayment(payment(saved.id, { amount: '400' }), 'first')
  assert.equal(await store.submitToAccounts(saved.id), 1)
  await assert.rejects(store.submitToAccounts(saved.id), /no new payments/)
  await store.recordPayment(payment(saved.id, { amount: '600', method: 'upi', reference: 'REMAINING' }), 'second')
  assert.equal(await store.submitToAccounts(saved.id), 1)
  const restored = createDemoSalesStore(config).getSnapshot().data
  assert.equal(restored.payments.filter((item) => item.status === 'pending-accounts').length, 2)
  assert.ok(restored.payments.every((item) => item.submittedAt && item.submittedBy === 'sales-user'))
  assert.equal(bookingSummary(saved, restored.payments).status, 'pending-accounts')
})

test('rapid duplicate Accounts submissions cannot duplicate the queue', async () => {
  const { store } = setup()
  await store.createBooking(booking, 'one')
  await store.recordPayment(payment('one'), 'p')
  const results = await Promise.allSettled([store.submitToAccounts('one'), store.submitToAccounts('one')])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(store.getSnapshot().data.payments.filter((item) => item.status === 'pending-accounts').length, 1)
})

test('read-only users, Accounts, expired sessions and changed organizations cannot mutate Sales data', async () => {
  const ctx = setup()
  await ctx.store.createBooking(booking, 'one')
  ctx.setIdentity({ ...salesperson(), permissions: ['deals:read'] })
  await assert.rejects(ctx.store.createBooking(booking, 'denied'), /does not allow/)
  await assert.rejects(ctx.store.recordPayment(payment('one'), 'denied-payment'), /does not allow/)
  await assert.rejects(ctx.store.submitToAccounts('one'), /does not allow/)
  ctx.setIdentity({ ...salesperson(), role: 'accounts', permissions: ['payments:*'] })
  await assert.rejects(ctx.store.recordPayment(payment('one'), 'accounts-payment'), /does not allow/)
  ctx.setIdentity(null)
  await assert.rejects(ctx.store.createBooking(booking, 'signed-out'), /does not allow/)
  ctx.setIdentity(salesperson('org-b'))
  await assert.rejects(ctx.store.createBooking(booking, 'different-org'), /does not allow/)
  assert.equal(ctx.store.getSnapshot().data.bookings.length, 1)
})

test('permissions are rechecked after waiting for a cross-tab lock', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let identity = salesperson()
  const storage = new MemoryStorage()
  const store = createDemoSalesStore({ organizationId: 'org-a', storage, getIdentity: () => identity, now,
    exclusive: async (operation) => { await gate; return operation() } })
  const pending = store.createBooking(booking, 'late')
  identity = null
  release()
  await assert.rejects(pending, /does not allow/)
  assert.equal(storage.values.size, 0)
})

test('stale stores read current persisted state before adding records', async () => {
  const ctx = setup()
  const stale = createDemoSalesStore(ctx.config)
  await ctx.store.createBooking(booking, 'first')
  await stale.createBooking({ ...booking, title: 'Another booking' }, 'second')
  ctx.store.reload()
  assert.equal(ctx.store.getSnapshot().data.bookings.length, 2)
})

test('a failed storage write does not publish success or replace the previous saved state', async () => {
  const ctx = setup()
  await ctx.store.createBooking(booking, 'first')
  const previous = ctx.storage.getItem(ctx.store.key)
  ctx.storage.setItem = () => { throw new Error('Quota exceeded') }
  await assert.rejects(ctx.store.recordPayment(payment('first'), 'not-saved'), /could not be saved/)
  assert.equal(ctx.store.getSnapshot().data.payments.length, 0)
  assert.equal(ctx.storage.getItem(ctx.store.key), previous)
})

test('corrupt, incompatible or inaccessible storage fails visibly and is never silently overwritten', async () => {
  for (const raw of ['{bad', JSON.stringify({ version: 99 }), JSON.stringify({ version: 1, organizationId: 'wrong', bookings: [], payments: [] })]) {
    const storage = new MemoryStorage()
    storage.setItem(demoStorageKey('org-a'), raw)
    const { store } = setup(storage)
    assert.ok(store.getSnapshot().error)
    await assert.rejects(store.createBooking(booking, 'no-overwrite'))
    assert.equal(storage.getItem(store.key), raw)
  }
  const { store } = setup({ getItem() { throw new Error('Blocked') }, setItem() {} })
  assert.match(store.getSnapshot().error, /storage is unavailable/)
})

test('persisted orphan payments, overpayments and invalid submission metadata are rejected', async () => {
  const ctx = setup()
  await ctx.store.createBooking(booking, 'one')
  await ctx.store.recordPayment(payment('one'), 'p')
  const raw = JSON.parse(ctx.storage.getItem(ctx.store.key))
  const copies = [
    { ...raw, payments: [{ ...raw.payments[0], bookingId: 'missing' }] },
    { ...raw, payments: [{ ...raw.payments[0], amountPaise: 200000 }] },
    { ...raw, payments: [{ ...raw.payments[0], status: 'pending-accounts' }] },
  ]
  for (const value of copies) assert.throws(() => decodeDemoSales(JSON.stringify(value), 'org-a'), /unavailable/)
})

test('payment dates, method choices, missing bookings and decimal precision are validated', () => {
  const b = { id: 'one', amountPaise: 100000, ...booking }
  assert.ok(validatePayment(payment('missing'), [b], []).bookingId)
  assert.ok(validatePayment(payment('one', { method: 'wire' }), [b], []).method)
  assert.ok(validatePayment(payment('one', { date: '2099-01-01' }), [b], [], '2026-11-09').date)
  assert.ok(validatePayment(payment('one', { amount: '1.001' }), [b], []).amount)
})

test('cancelled operations do not save any data', async () => {
  const { store, storage } = setup()
  const controller = new AbortController()
  const pending = store.createBooking(booking, 'cancelled', { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(storage.values.size, 0)
})
