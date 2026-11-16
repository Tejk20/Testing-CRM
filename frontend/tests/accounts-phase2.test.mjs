import assert from 'node:assert/strict'
import test from 'node:test'
import { createDemoSalesStore, decodeDemoSales } from '../src/features/sales/workflow/store.ts'
import { bookingSummary } from '../src/features/sales/workflow/model.ts'
import { invoiceAccess, invoiceCustomerKey, invoiceTransitionBlock, selectReceivables, validateInvoice } from '../src/features/finance/invoices/model.ts'

const identity = (role = 'accounts', id = 'accounts-a', org = 'org-a', permissions = ['invoices:*', 'payments:*', 'approvals:approve', 'customers:read']) => ({
  role, user: { id, email: id + '@example.test', full_name: id }, organization: { id: org, name: org }, permissions,
})
const sales = () => identity('sales', 'sales-a', 'org-a', ['deals:*', 'leads:*', 'customers:read'])
const bookingValues = { customer: 'Fictional customer', title: 'Test service', amount: '1000', date: '2026-11-01', notes: '' }
const invoiceValues = (bookingId, changes = {}) => ({ bookingId, date: '2026-11-01', dueDate: '2026-11-05', notes: 'Fictional invoice', ...changes })
const paymentValues = (bookingId, amount, method = 'cash', reference = '') => ({ bookingId, amount, method, reference, date: '2026-11-10', notes: '' })
class MemoryStorage {
  entries = new Map()
  writes = 0
  getItem(key) { return this.entries.get(key) ?? null }
  setItem(key, value) { this.writes++; this.entries.set(key, value) }
}
async function setup() {
  let user = sales()
  const storage = new MemoryStorage()
  const config = { organizationId: 'org-a', storage, getIdentity: () => user, now: () => new Date('2026-11-11T12:00:00Z') }
  const store = createDemoSalesStore(config)
  const booking = await store.createBooking(bookingValues, 'booking-a')
  user = identity()
  return { store, storage, config, booking, setUser: (next) => { user = next } }
}
async function issued(ctx) {
  let invoice = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', invoice.history.length)
  ctx.setUser(identity('accounts', 'accounts-b'))
  return ctx.store.transitionInvoice(invoice.id, 'issued', 'Checked booking', invoice.history.length)
}

test('invoice drafts are separate from payments, use the booking value and survive reload', async () => {
  const ctx = await setup()
  const invoice = await ctx.store.createInvoice({ ...invoiceValues(ctx.booking.id), amountPaise: 1, status: 'issued', id: 'forged' }, 'invoice-a')
  assert.equal(invoice.id, 'invoice-a')
  assert.equal(invoice.status, 'draft')
  assert.equal(invoice.amountPaise, 100000)
  assert.equal(ctx.store.getSnapshot().data.payments.length, 0)
  const restored = createDemoSalesStore(ctx.config).getSnapshot().data
  assert.equal(restored.version, 3)
  assert.deepEqual(restored.invoices[0], invoice)
  assert.equal(invoice.history[0].by.id, 'accounts-a')
  assert.equal(invoice.history[0].action, 'created')
})

test('invoice creation is idempotent and concurrent duplicate booking invoices are blocked', async () => {
  const ctx = await setup()
  const values = invoiceValues(ctx.booking.id)
  const [first, same] = await Promise.all([ctx.store.createInvoice(values, 'invoice-a'), ctx.store.createInvoice(values, 'invoice-a')])
  assert.equal(first.id, same.id)
  await assert.rejects(ctx.store.createInvoice({ ...values, notes: 'changed' }, 'invoice-a'), /already used/)
  await assert.rejects(ctx.store.createInvoice(values, 'invoice-b'), /active invoice/)
  assert.equal(ctx.store.getSnapshot().data.invoices.length, 1)
})

test('invoice forms validate tenant booking, real dates, due order and note limits before saving', async () => {
  const ctx = await setup()
  for (const changes of [{ bookingId: 'foreign' }, { date: '2026-02-30' }, { dueDate: '2026-10-31' }, { notes: 'x'.repeat(2001) }]) {
    const values = invoiceValues(ctx.booking.id, changes)
    assert.ok(Object.keys(validateInvoice(values, [ctx.booking])).length)
    await assert.rejects(ctx.store.createInvoice(values, 'invalid'))
  }
  assert.equal(ctx.store.getSnapshot().data.invoices.length, 0)
})

test('invoice mutations require business role and current server capabilities, not administration or ownership assumptions', async () => {
  const ctx = await setup()
  for (const user of [sales(), identity('sales', 'sales-a', 'org-a', ['*:*']), identity('admin', 'admin', 'org-a', ['settings:*']), identity('operations', 'ops'), identity('accounts', 'reader', 'org-a', ['invoices:read'])]) {
    ctx.setUser(user)
    assert.equal(invoiceAccess(user).create, false)
    await assert.rejects(ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'unauthorized'), /session/)
  }
  ctx.setUser(identity('ceo', 'ceo', 'org-a', ['*:*']))
  assert.equal(invoiceAccess(ctx.config.getIdentity()).create, true)
  await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'ceo-invoice')
})

test('invoice issue requires independent reviewer, including creator promotion and a different preparer', async () => {
  const ctx = await setup()
  let invoice = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  ctx.setUser(identity('accounts', 'preparer'))
  invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
  for (const user of [identity('ceo', 'accounts-a', 'org-a', ['*:*']), identity('accounts', 'preparer')]) {
    ctx.setUser(user)
    assert.match(invoiceTransitionBlock(user, invoice, 'issued'), /different/)
    await assert.rejects(ctx.store.transitionInvoice(invoice.id, 'issued', '', 2), /different/)
  }
  ctx.setUser(identity('accounts', 'accounts-b'))
  const result = await ctx.store.transitionInvoice(invoice.id, 'issued', 'Reviewed', 2)
  assert.equal(result.status, 'issued')
  assert.equal(result.history.at(-1).by.id, 'accounts-b')
  assert.equal(result.history.at(-1).reason, 'Reviewed')
})

test('issued invoices are final, duplicate issue is rejected and no history is duplicated', async () => {
  const ctx = await setup()
  const invoice = await issued(ctx)
  const writes = ctx.storage.writes
  await assert.rejects(ctx.store.transitionInvoice(invoice.id, 'issued', '', 2), /changed/)
  await assert.rejects(ctx.store.transitionInvoice(invoice.id, 'cancelled', 'Cancel', 3), /final/)
  await assert.rejects(ctx.store.updateInvoice(invoice.id, invoiceValues(ctx.booking.id), 3), /draft/)
  assert.equal(ctx.storage.writes, writes)
  assert.equal(ctx.store.getSnapshot().data.invoices[0].history.length, 3)
})

test('return-to-draft requires a reason, preserves audit and allows controlled revision', async () => {
  const ctx = await setup()
  let invoice = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
  ctx.setUser(identity('accounts', 'accounts-b'))
  await assert.rejects(ctx.store.transitionInvoice(invoice.id, 'returned', '   ', 2), /reason/)
  invoice = await ctx.store.transitionInvoice(invoice.id, 'returned', 'Correct due date', 2)
  assert.equal(invoice.status, 'draft')
  invoice = await ctx.store.updateInvoice(invoice.id, invoiceValues(ctx.booking.id, { dueDate: '2026-11-20', notes: 'Corrected' }), 3)
  assert.equal(invoice.dueDate, '2026-11-20')
  assert.equal(invoice.history[2].reason, 'Correct due date')
  assert.equal(invoice.history[0].values.dueDate, '2026-11-05')
})

test('draft cancellation requires reason, keeps payment history and permits a replacement invoice', async () => {
  const ctx = await setup()
  const draft = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  await assert.rejects(ctx.store.transitionInvoice(draft.id, 'cancelled', '', 1), /reason/)
  const cancelled = await ctx.store.transitionInvoice(draft.id, 'cancelled', 'Duplicate preparation', 1)
  assert.equal(cancelled.status, 'cancelled')
  await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-b')
  assert.equal(ctx.store.getSnapshot().data.invoices.length, 2)
  assert.equal(ctx.store.getSnapshot().data.bookings.length, 1)
})

test('stale edits, changed booking links and unsupported status transitions cannot save', async () => {
  const ctx = await setup()
  const draft = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  await assert.rejects(ctx.store.transitionInvoice(draft.id, 'issued', '', 1), /status/)
  await assert.rejects(ctx.store.transitionInvoice(draft.id, 'forged', '', 1), /supported/)
  await assert.rejects(ctx.store.updateInvoice(draft.id, invoiceValues('foreign'), 1), /linked booking/)
  await ctx.store.updateInvoice(draft.id, invoiceValues(ctx.booking.id, { notes: 'Updated' }), 1)
  await assert.rejects(ctx.store.updateInvoice(draft.id, invoiceValues(ctx.booking.id), 1), /changed/)
  await assert.rejects(ctx.store.transitionInvoice(draft.id, 'prepared', '', 1), /changed/)
})

test('invoice updates strip foreign fields and cannot overwrite status, history or amounts', async () => {
  const ctx = await setup()
  const draft = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  const result = await ctx.store.updateInvoice(draft.id, { ...invoiceValues(ctx.booking.id), notes: 'Allowed', status: 'issued', history: [], amountPaise: 1 }, 1)
  assert.equal(result.status, 'draft')
  assert.equal(result.amountPaise, 100000)
  assert.equal(result.history.length, 2)
})

test('future-dated invoices cannot issue and a backwards device clock cannot change history', async () => {
  const ctx = await setup()
  let invoice = await ctx.store.createInvoice(invoiceValues(ctx.booking.id, { date: '2026-11-20', dueDate: '2026-11-21' }), 'invoice-a')
  invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
  ctx.setUser(identity('accounts', 'accounts-b'))
  await assert.rejects(ctx.store.transitionInvoice(invoice.id, 'issued', '', 2), /invoice date/)
  const backwards = createDemoSalesStore({ ...ctx.config, now: () => new Date('2026-11-10T00:00:00Z') })
  await assert.rejects(backwards.transitionInvoice(invoice.id, 'returned', 'Fix', 2), /clock/)
})

test('issued receivables subtract verified receipts only and preserve Sales partial/rejected statuses', async () => {
  const ctx = await setup()
  ctx.setUser(sales())
  for (const [amount, method, ref] of [['200', 'cash', ''], ['300', 'upi', 'TEST-UPI'], ['100', 'online', 'TEST-ONLINE']]) {
    await ctx.store.recordPayment(paymentValues(ctx.booking.id, amount, method, ref), method)
  }
  await ctx.store.submitToAccounts(ctx.booking.id)
  ctx.setUser(identity())
  await ctx.store.decidePayment('cash', { outcome: 'verified', reason: '' })
  await ctx.store.decidePayment('upi', { outcome: 'rejected', reason: 'Reference mismatch' })
  await issued(ctx)
  const data = ctx.store.getSnapshot().data
  const result = selectReceivables(data, identity(), '2026-11-11')
  assert.equal(result.issuedPaise, 100000)
  assert.equal(result.verifiedPaise, 20000)
  assert.equal(result.outstandingPaise, 80000)
  assert.equal(result.overduePaise, 80000)
  assert.equal(result.rows[0].pendingPaise, 10000)
  const salesSummary = bookingSummary(ctx.booking, data.payments)
  assert.equal(salesSummary.remainingPaise, 70000)
  assert.equal(salesSummary.status, 'pending-accounts')
  assert.equal(salesSummary.rejected[0].decision.reason, 'Reference mismatch')
})

test('drafts and prepared documents never inflate issued receivables or overdue totals', async () => {
  const ctx = await setup()
  let invoice = await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  for (const status of ['draft', 'prepared']) {
    if (status === 'prepared') invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
    const totals = selectReceivables(ctx.store.getSnapshot().data, identity(), '2026-11-11')
    assert.equal(totals.issuedPaise, 0)
    assert.equal(totals.outstandingPaise, 0)
    assert.equal(totals.overduePaise, 0)
    assert.equal(totals.rows[0].outstandingPaise, null)
  }
})

test('fully verified invoices settle at zero and due-today invoices are not overdue', async () => {
  const ctx = await setup()
  await issued(ctx)
  assert.equal(selectReceivables(ctx.store.getSnapshot().data, identity(), '2026-11-05').overduePaise, 0)
  ctx.setUser(sales())
  await ctx.store.recordPayment(paymentValues(ctx.booking.id, '1000'), 'full')
  await ctx.store.submitToAccounts(ctx.booking.id)
  ctx.setUser(identity())
  await ctx.store.decidePayment('full', { outcome: 'verified', reason: '' })
  const totals = selectReceivables(ctx.store.getSnapshot().data, identity(), '2026-11-11')
  assert.equal(totals.outstandingPaise, 0)
  assert.equal(totals.overduePaise, 0)
})

test('receivable projections enforce tenant and combined invoice/payment read permissions', async () => {
  const ctx = await setup()
  const data = ctx.store.getSnapshot().data
  for (const user of [sales(), identity('accounts', 'b', 'org-b'), identity('accounts', 'b', 'org-a', ['invoices:read']), identity('accounts', 'b', 'org-a', ['payments:read'])]) assert.equal(selectReceivables(data, user, '2026-11-11'), null)
  assert.equal(selectReceivables(null, identity(), '2026-11-11'), null)
  assert.equal(selectReceivables(data, null, '2026-11-11'), null)
})

test('customer history uses real IDs and never merges unrelated free-text customers with identical names', () => {
  const first = { id: 'a', customer: 'Same name', customerId: null }
  const second = { ...first, id: 'b' }
  assert.notEqual(invoiceCustomerKey(first), invoiceCustomerKey(second))
  assert.equal(invoiceCustomerKey({ ...first, customerId: 'live-id' }), invoiceCustomerKey({ ...second, customerId: 'live-id', customer: 'Renamed' }))
})

test('legacy v1/v2 storage is normalized without writes and invoices persist on the next action', async () => {
  const ctx = await setup()
  for (const version of [1, 2]) {
    const source = { ...ctx.store.getSnapshot().data, version }
    delete source.invoices
    const raw = JSON.stringify(source)
    const writes = ctx.storage.writes
    ctx.storage.entries.set(ctx.store.key, raw)
    const restored = createDemoSalesStore(ctx.config)
    assert.deepEqual(restored.getSnapshot().data.invoices, [])
    assert.equal(ctx.storage.getItem(ctx.store.key), raw)
    assert.equal(ctx.storage.writes, writes)
    await restored.createInvoice(invoiceValues(ctx.booking.id), 'invoice-' + version)
    assert.equal(JSON.parse(ctx.storage.getItem(ctx.store.key)).version, 3)
  }
})

test('corrupt invoice histories, fake decisions, duplicate active invoices and altered values fail closed without overwriting', async () => {
  const ctx = await setup()
  await issued(ctx)
  const good = JSON.parse(ctx.storage.getItem(ctx.store.key))
  const mutations = [
    (data) => { delete data.invoices },
    (data) => { data.invoices[0].amountPaise = 1 },
    (data) => { data.invoices[0].status = 'draft' },
    (data) => { data.invoices[0].history[2].by.id = 'accounts-a' },
    (data) => { data.invoices[0].history[1].from = 'issued' },
    (data) => { data.invoices.push({ ...data.invoices[0], id: 'second' }) },
    (data) => { data.invoices[0].history[0].values.dueDate = '2026-02-30' },
  ]
  for (const mutate of mutations) {
    const copy = structuredClone(good); mutate(copy)
    const raw = JSON.stringify(copy)
    assert.throws(() => decodeDemoSales(raw, 'org-a'), /unavailable/)
    ctx.storage.entries.set(ctx.store.key, raw)
    const restored = createDemoSalesStore(ctx.config)
    assert.equal(restored.getSnapshot().data, null)
    await assert.rejects(restored.createInvoice(invoiceValues(ctx.booking.id), 'invalid'))
    assert.equal(ctx.storage.getItem(ctx.store.key), raw)
  }
})

test('tenant changes, permission revocation, cancelled requests and failed storage cannot report saved invoice success', async () => {
  const ctx = await setup()
  ctx.setUser(identity('accounts', 'accounts-a', 'org-b'))
  await assert.rejects(ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'foreign'), /organization/)
  ctx.setUser(null)
  await assert.rejects(ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'signed-out'), /session/)
  ctx.setUser(identity())
  const controller = new AbortController(); controller.abort()
  await assert.rejects(ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'cancelled', { signal: controller.signal }), { name: 'AbortError' })
  ctx.storage.setItem = () => { throw new Error('quota') }
  await assert.rejects(ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'quota'), /not be saved/)
  assert.equal(ctx.store.getSnapshot().data.invoices.length, 0)
})

test('payment independent review remains enforced after invoice preparation and role switching', async () => {
  const ctx = await setup()
  ctx.setUser(sales())
  await ctx.store.recordPayment(paymentValues(ctx.booking.id, '100'), 'receipt')
  await ctx.store.submitToAccounts(ctx.booking.id)
  ctx.setUser(identity('ceo', 'sales-a', 'org-a', ['*:*']))
  await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  await assert.rejects(ctx.store.decidePayment('receipt', { outcome: 'verified', reason: '' }), /different/)
})

test('invoice permissions are rechecked after a browser lock wait and other tenants cannot address saved invoices', async () => {
  const ctx = await setup()
  await ctx.store.createInvoice(invoiceValues(ctx.booking.id), 'invoice-a')
  const second = createDemoSalesStore({ ...ctx.config, organizationId: 'org-b', getIdentity: () => identity('accounts', 'b', 'org-b') })
  assert.deepEqual(second.getSnapshot().data.invoices, [])
  await assert.rejects(second.transitionInvoice('invoice-a', 'prepared', '', 1), /unavailable/)
  ctx.config.exclusive = async (operation) => { ctx.setUser(sales()); return operation() }
  await assert.rejects(ctx.store.transitionInvoice('invoice-a', 'prepared', '', 1), /session/)
  assert.equal(ctx.store.getSnapshot().data.invoices[0].status, 'draft')
})
