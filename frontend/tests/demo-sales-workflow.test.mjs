import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemoSalesStore, decodeDemoSales, demoStorageKey } from '../src/features/sales/workflow/store.ts'
import { bookingReference, bookingSummary, parseAmount, paymentReference, validDate, validateBooking, validatePayment, validateVerification, verificationBlock, workflowAccess } from '../src/features/sales/workflow/model.ts'
import { filterReviews, reviewTotals } from '../src/features/sales/workflow/reviews.ts'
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

test('the workflow requires existing capabilities and keeps payment readers without approval access read-only', () => {
  assert.deepEqual(workflowAccess(salesperson()), { sales: true, create: true, record: true, submit: true, accounts: false, verify: false })
  const readOnly = { ...salesperson(), permissions: ['deals:read'] }
  assert.deepEqual(workflowAccess(readOnly), { sales: true, create: false, record: false, submit: false, accounts: false, verify: false })
  const accounts = { ...salesperson(), role: 'accounts', permissions: ['payments:*', 'customers:read'] }
  assert.equal(canAccessModule(accounts, '/sales'), false)
  assert.deepEqual(workflowAccess(accounts), { sales: false, create: false, record: false, submit: false, accounts: true, verify: false })
  assert.equal(workflowAccess({ ...salesperson(), permissions: ['leads:*'] }).sales, false)
  assert.deepEqual(workflowAccess({ ...salesperson(), role: 'ceo', permissions: ['*:*'] }),
    { sales: true, create: true, record: true, submit: true, accounts: true, verify: true })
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

const reviewer = (overrides = {}) => ({ ...salesperson(),
  user: { id: 'accounts-user', full_name: 'Example Accountant', email: 'accounts@example.test' },
  role: 'accounts', permissions: ['payments:*', 'approvals:approve', 'customers:read'], ...overrides,
})
const approve = { outcome: 'verified', reason: '' }
const reject = { outcome: 'rejected', reason: 'Reference does not match the evidence.' }
async function submitted(ctx = setup()) {
  await ctx.store.createBooking(booking, 'booking')
  await ctx.store.recordPayment(payment('booking'), 'payment')
  await ctx.store.submitToAccounts('booking')
  ctx.setIdentity(reviewer())
  return ctx
}

test('a permitted independent reviewer approves with persisted identity, timestamps, transitions and audit history', async () => {
  const ctx = await submitted()
  const result = await ctx.store.decidePayment('payment', { ...approve, reason: ' Checked evidence. ' })
  assert.equal(result.status, 'verified')
  assert.deepEqual(result.decision, { outcome: 'verified', reason: 'Checked evidence.', at: now().toISOString(),
    by: { id: 'accounts-user', name: 'Example Accountant', role: 'accounts' } })
  const restored = createDemoSalesStore(ctx.config).getSnapshot().data
  assert.equal(restored.version, 3)
  assert.equal(restored.payments[0].status, 'verified')
  assert.deepEqual(restored.audit.map((event) => event.action), ['booking-created', 'payment-recorded', 'payment-submitted', 'payment-verified'])
  assert.deepEqual(restored.audit.at(-1), { id: 'audit:payment:payment-verified', bookingId: 'booking', paymentId: 'payment',
    action: 'payment-verified', at: now().toISOString(), by: result.decision.by, from: 'pending-accounts', to: 'verified',
    reason: 'Checked evidence.', legacy: false })
  assert.equal(bookingSummary(restored.bookings[0], restored.payments).status, 'partially-verified')
  assert.doesNotMatch(ctx.storage.getItem(ctx.store.key), /accounts@example|sales@example|password|access_token/)
})

test('rejection requires a non-blank reason, rejects invalid outcomes and limits notes without saving', async () => {
  const ctx = await submitted()
  const before = ctx.storage.getItem(ctx.store.key)
  for (const values of [{ outcome: 'rejected', reason: ' \n ' }, { ...approve, reason: 'x'.repeat(2001) }, { outcome: 'paid', reason: '' }]) {
    assert.ok(Object.keys(validateVerification(values)).length)
    await assert.rejects(ctx.store.decidePayment('payment', values))
    assert.equal(ctx.storage.getItem(ctx.store.key), before)
  }
  const result = await ctx.store.decidePayment('payment', { ...reject, reason: '  Missing evidence.  ' })
  assert.equal(result.status, 'rejected')
  assert.equal(result.decision.reason, 'Missing evidence.')
  assert.equal(ctx.store.getSnapshot().data.audit.at(-1).action, 'payment-rejected')
})

test('Sales, payment-only readers and users without payment read cannot verify even through store commands', async () => {
  const ctx = await submitted()
  for (const identity of [salesperson(), { ...salesperson(), permissions: ['*:*'] },
    reviewer({ permissions: ['payments:*'] }), reviewer({ permissions: ['approvals:approve', 'invoices:read'] }),
    null, reviewer({ organization: { id: 'other', name: 'Other' } })]) {
    ctx.setIdentity(identity)
    if (identity) assert.equal(workflowAccess(identity).verify && identity.organization.id === 'org-a', false)
    await assert.rejects(ctx.store.decidePayment('payment', approve), /does not allow/)
  }
  assert.equal(ctx.store.getSnapshot().data.audit.length, 3)
})

test('the recorder and submitter cannot review their own receipts, including after gaining CEO permissions', async () => {
  const ctx = setup()
  await ctx.store.createBooking(booking, 'booking')
  await ctx.store.recordPayment(payment('booking'), 'payment')
  ctx.setIdentity({ ...salesperson(), user: { ...salesperson().user, id: 'submitter' } })
  await ctx.store.submitToAccounts('booking')
  for (const id of ['sales-user', 'submitter']) {
    const identity = reviewer({ role: 'ceo', permissions: ['*:*'], user: { ...reviewer().user, id } })
    ctx.setIdentity(identity)
    assert.match(verificationBlock(identity, ctx.store.getSnapshot().data.payments[0]), /different authorized user/)
    await assert.rejects(ctx.store.decidePayment('payment', approve), /different authorized user/)
  }
  ctx.setIdentity(reviewer())
  await ctx.store.decidePayment('payment', approve)
})

test('recorded or missing payments cannot be decided and terminal decisions cannot be repeated, reversed or resubmitted', async () => {
  for (const outcome of [approve, reject]) {
    const ctx = setup()
    await ctx.store.createBooking(booking, 'booking')
    await ctx.store.recordPayment(payment('booking'), 'payment')
    ctx.setIdentity(reviewer())
    await assert.rejects(ctx.store.decidePayment('payment', outcome), /submitted/)
    await assert.rejects(ctx.store.decidePayment('missing', outcome), /organization/)
    ctx.setIdentity(salesperson())
    await ctx.store.submitToAccounts('booking')
    ctx.setIdentity(reviewer())
    await ctx.store.decidePayment('payment', outcome)
    for (const attempted of [approve, reject]) await assert.rejects(ctx.store.decidePayment('payment', attempted), /cannot be changed/)
    ctx.setIdentity(salesperson())
    await assert.rejects(ctx.store.submitToAccounts('booking'), /no new payments/)
    assert.equal(ctx.store.getSnapshot().data.audit.length, 4)
  }
})

test('concurrent and stale-store decisions reread persisted state and record exactly one decision', async () => {
  const ctx = await submitted()
  const stale = createDemoSalesStore(ctx.config)
  const results = await Promise.allSettled([ctx.store.decidePayment('payment', approve), ctx.store.decidePayment('payment', reject)])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  await assert.rejects(stale.decidePayment('payment', reject), /cannot be changed/)
  stale.reload()
  assert.equal(stale.getSnapshot().data.payments[0].status, 'verified')
  assert.equal(stale.getSnapshot().data.audit.filter((event) => event.action === 'payment-verified').length, 1)
})

test('verification rechecks changed permission, organization and sign-out after the lock wait', async () => {
  for (const next of [null, reviewer({ permissions: ['payments:read'] }), reviewer({ organization: { id: 'other', name: 'Other' } })]) {
    const ctx = await submitted()
    let release
    const gate = new Promise((resolve) => { release = resolve })
    const locked = createDemoSalesStore({ ...ctx.config, exclusive: async (operation) => { await gate; return operation() } })
    const pending = locked.decidePayment('payment', approve)
    ctx.setIdentity(next)
    release()
    await assert.rejects(pending, /does not allow/)
    assert.equal(locked.getSnapshot().data.payments[0].status, 'pending-accounts')
  }
})

test('verification cancellation, storage failure and clock reversal retain pending state and audit', async () => {
  const ctx = await submitted()
  const original = ctx.storage.getItem(ctx.store.key)
  const controller = new AbortController()
  const operation = ctx.store.decidePayment('payment', approve, { signal: controller.signal })
  controller.abort()
  await assert.rejects(operation, { name: 'AbortError' })
  const earlier = createDemoSalesStore({ ...ctx.config, now: () => new Date('2026-11-08T12:00:00Z') })
  await assert.rejects(earlier.decidePayment('payment', approve), /before submission/)
  ctx.storage.setItem = () => { throw new Error('Storage is full') }
  await assert.rejects(ctx.store.decidePayment('payment', approve), /could not be saved/)
  assert.equal(ctx.storage.getItem(ctx.store.key), original)
  assert.equal(ctx.store.getSnapshot().data.payments[0].status, 'pending-accounts')
  assert.equal(ctx.store.getSnapshot().data.audit.length, 3)
})

test('rejected receipts release balance, retain evidence and references, and allow only distinct replacements', async () => {
  const ctx = setup()
  const saved = await ctx.store.createBooking(booking, 'booking')
  await ctx.store.recordPayment(payment('booking', { amount: '1000', method: 'upi', reference: 'ORIGINAL' }), 'payment')
  await ctx.store.submitToAccounts('booking')
  ctx.setIdentity(reviewer())
  await ctx.store.decidePayment('payment', reject)
  let summary = bookingSummary(saved, ctx.store.getSnapshot().data.payments)
  assert.equal(summary.status, 'payment-rejected')
  assert.equal(summary.recordedPaise, 0)
  assert.equal(summary.remainingPaise, 100000)
  ctx.setIdentity(salesperson())
  await assert.rejects(ctx.store.recordPayment(payment('booking', { method: 'online', reference: 'original' }), 'duplicate'), /already recorded/)
  await ctx.store.recordPayment(payment('booking', { amount: '1000', method: 'upi', reference: 'REPLACEMENT' }), 'replacement')
  await ctx.store.submitToAccounts('booking')
  assert.equal(bookingSummary(saved, ctx.store.getSnapshot().data.payments).status, 'pending-accounts')
  ctx.setIdentity(reviewer())
  await ctx.store.decidePayment('replacement', approve)
  summary = bookingSummary(saved, ctx.store.getSnapshot().data.payments)
  assert.equal(summary.status, 'verified')
  assert.equal(summary.verifiedPaise, 100000)
  assert.equal(summary.rejected.length, 1)
  assert.equal(summary.remainingPaise, 0)
  assert.equal(createDemoSalesStore(ctx.config).getSnapshot().data.audit.length, 7)
})

test('review views intersect search, status and method, exclude drafts, and preserve all-record KPI totals', async () => {
  const ctx = await submitted()
  await ctx.store.decidePayment('payment', approve)
  ctx.setIdentity(salesperson())
  await ctx.store.recordPayment(payment('booking', { method: 'upi', reference: 'CHECK-REF', amount: '100' }), 'upi')
  await ctx.store.submitToAccounts('booking')
  await ctx.store.recordPayment(payment('booking', { method: 'online', reference: 'ONLINE-REF', amount: '150' }), 'online')
  await ctx.store.submitToAccounts('booking')
  ctx.setIdentity(reviewer())
  await ctx.store.decidePayment('online', reject)
  ctx.setIdentity(salesperson())
  await ctx.store.recordPayment(payment('booking', { notes: 'Draft receipt', amount: '10' }), 'draft')
  const data = ctx.store.getSnapshot().data
  const all = { status: 'all', method: '', search: '' }
  assert.equal(filterReviews(data, all).length, 3)
  for (const search of ['example customer', 'Example Service', bookingReference(data.bookings[0]), paymentReference(data.payments.find((item) => item.id === 'upi')), 'check-ref']) {
    assert.ok(filterReviews(data, { ...all, search }).length, search)
  }
  assert.equal(filterReviews(data, { ...all, status: 'pending-accounts', method: 'upi', search: ' CHECK-REF ' })[0].id, 'upi')
  assert.equal(filterReviews(data, { ...all, status: 'verified', method: 'upi' }).length, 0)
  assert.equal(filterReviews(data, { ...all, status: 'rejected' })[0].id, 'online')
  assert.equal(filterReviews(data, { ...all, search: 'does-not-exist' }).length, 0)
  assert.deepEqual(reviewTotals(data), { pending: 1, verified: 1, rejected: 1, verifiedPaise: 25050 })
})

test('Phase 2 data is read without overwriting, then migrated on the next action without inventing actor details', async () => {
  const ctx = await submitted()
  const current = JSON.parse(ctx.storage.getItem(ctx.store.key))
  const legacy = JSON.stringify({ version: 1, organizationId: current.organizationId, bookings: current.bookings,
    payments: current.payments.map(({ decision: _decision, ...rest }) => rest) })
  ctx.storage.setItem(ctx.store.key, legacy)
  const restored = createDemoSalesStore(ctx.config)
  assert.equal(ctx.storage.getItem(ctx.store.key), legacy)
  assert.equal(restored.getSnapshot().data.audit.length, 3)
  assert.ok(restored.getSnapshot().data.audit.every((event) => event.legacy && event.by.name === null && event.by.role === null))
  assert.equal(restored.getSnapshot().data.payments[0].decision, null)
  await restored.decidePayment('payment', approve)
  assert.equal(JSON.parse(ctx.storage.getItem(ctx.store.key)).version, 3)
  assert.equal(restored.getSnapshot().data.audit.length, 4)
  assert.equal(restored.getSnapshot().data.audit.at(-1).legacy, false)
})

test('missing audit events, inconsistent metadata, self-verification and blank persisted rejections are rejected', async () => {
  const ctx = await submitted()
  await ctx.store.decidePayment('payment', reject)
  const raw = ctx.storage.getItem(ctx.store.key)
  const corruptions = [
    (data) => { data.audit.pop() },
    (data) => { data.audit[0].by.id = 'wrong-actor' },
    (data) => { data.audit.at(-1).to = 'verified' },
    (data) => { data.audit.at(-1).reason = 'Different reason' },
    (data) => { data.payments[0].decision = null },
    (data) => { data.payments[0].decision.outcome = 'verified' },
    (data) => { data.payments[0].decision.reason = ' ' },
    (data) => { data.payments[0].decision.by.id = 'sales-user' },
    (data) => { data.payments[0].decision.by.role = 'sales' },
    (data) => { data.payments[0].decision.at = '2026-11-01T12:00:00Z' },
  ]
  for (const corrupt of corruptions) {
    const data = JSON.parse(raw)
    corrupt(data)
    assert.throws(() => decodeDemoSales(JSON.stringify(data), 'org-a'), /unavailable/)
  }
})

test('recording and submitting a receipt together only queues the new receipt and is safe to retry', async () => {
  const { store } = setup()
  await store.createBooking(booking, 'booking-one')
  await store.recordPayment(payment('booking-one'), 'saved-receipt')
  for (let attempt = 0; attempt < 2; attempt++) {
    const submitted = await store.recordPayment(payment('booking-one', { amount: '125.00' }), 'submitted-receipt', { submitForReview: true })
    assert.equal(submitted.status, 'pending-accounts')
  }
  const { payments, audit } = store.getSnapshot().data
  assert.equal(payments.find((item) => item.id === 'saved-receipt').status, 'recorded')
  assert.equal(audit.filter((event) => event.action === 'payment-submitted').length, 1)
})

test('Sales payment progress reflects partial and full receipts while Accounts review is pending', async () => {
  const { store } = setup()
  const saved = await store.createBooking(booking, 'progress-booking')
  const summary = () => bookingSummary(saved, store.getSnapshot().data.payments)
  assert.equal(summary().paymentStatus, 'unpaid')
  await store.recordPayment(payment(saved.id, { amount: '300' }), 'partial', { submitForReview: true })
  assert.equal(summary().paymentStatus, 'partial')
  assert.equal(summary().remainingPaise, 70000)
  assert.equal(summary().status, 'pending-accounts')
  await store.recordPayment(payment(saved.id, { amount: '700' }), 'final', { submitForReview: true })
  assert.equal(summary().paymentStatus, 'paid')
  assert.equal(summary().remainingPaise, 0)
  assert.equal(summary().status, 'pending-accounts')
})
