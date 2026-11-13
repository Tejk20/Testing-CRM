import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '../src/lib/api/errors.ts'
import { decodeDjangoError } from '../src/lib/api/django.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { liveDestination, liveHome } from '../src/features/auth/live/navigation.ts'
import { createRecordsService } from '../src/features/records/service.ts'
import { recordMutationValues, recordValues, validateRecord } from '../src/features/records/fields.ts'
import { createDemoSalesStore, decodeDemoSales } from '../src/features/sales/workflow/store.ts'

const rolePermissions = { ceo: ['*:*'], sales: ['customers:read', 'customers:create', 'customers:update', 'leads:*', 'deals:*'], accounts: ['customers:read', 'payments:*', 'invoices:*', 'approvals:approve'], operations: ['customers:read', 'orders:*', 'bookings:*'], admin: ['customers:*', 'leads:*', 'users:*', 'settings:*'] }
const identity = (role = 'sales', changes = {}) => ({ user: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', full_name: 'Fixture user', email: 'fixture@example.test' }, organization: { id: 'org-a', name: 'Fixture A' }, role, permissions: rolePermissions[role], ...changes })
const tokens = { access: 'fixture-access', refresh: 'fixture-refresh' }
const auth = (overrides = {}) => ({ login: async () => ({ requires_org_selection: false, tokens }), register: async () => ({ organization: identity().organization, tokens }), me: async () => identity(), refresh: async () => ({ access: 'rotated-access', refresh: 'rotated-refresh' }), ...overrides })
const input = { email: 'fixture@example.test', password: 'synthetic-test-input' }
const customerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const otherCustomerId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const customer = { id: customerId, name: 'Fixture customer', email: '', phone: '', company_name: '', gst_number: '', address: '', notes: '', created_at: '2026-11-11T00:00:00Z', updated_at: '2026-11-11T00:00:00Z' }
const lead = { id: 'lead-one', name: 'Fixture lead', email: '', phone: '', source: '', status: 'new', estimated_value: '100.00', assigned_to: identity().user.id, customer: customerId, created_at: customer.created_at, updated_at: customer.updated_at }
const envelope = (data) => ({ success: true, data })
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done }); return { promise, resolve } }

test('all supported roles land in an allowed workspace and missing capabilities fall back safely', () => {
  for (const [role, path] of Object.entries({ ceo: '/dashboard', sales: '/sales', accounts: '/finance', operations: '/operations', admin: '/settings' })) assert.equal(liveHome(identity(role)), '/live' + path)
  assert.equal(liveHome(identity('sales', { permissions: ['customers:read'] })), '/live/crm')
  assert.equal(liveHome(identity('accounts', { permissions: [] })), '/live/dashboard')
})

test('post-login destinations retain permitted customer/booking details and reject foreign or forbidden routes', () => {
  const sales = identity()
  assert.equal(liveDestination(sales, '/live/crm/' + customerId), '/live/crm/' + customerId)
  assert.equal(liveDestination(sales, '/live/sales?booking=one'), '/live/sales?booking=one')
  for (const path of ['https://evil.invalid/live/sales', '//evil.invalid', '/live/finance', '/live/settings', '/live/not-a-module', '/live/../../dashboard', '/live/\\evil']) assert.equal(liveDestination(sales, path), '/live/sales')
  assert.equal(liveDestination(identity('accounts'), '/live/sales/leads'), '/live/finance')
  assert.equal(liveDestination(identity('sales', { permissions: ['deals:read'] }), '/live/sales/leads'), '/live/sales')
  assert.equal(liveDestination(identity('admin'), '/live/settings?role=ceo'), '/live/settings?role=ceo') // URL values never grant permissions.
})

test('access checks coalesce, suspend requests, and publish changed server permissions', async () => {
  const gate = deferred()
  let calls = 0
  const session = createDjangoSession(auth({ me: async () => ++calls === 1 ? identity() : gate.promise }), { request: async () => 'ok' })
  await session.signIn(input)
  const revision = session.getSnapshot().accessRevision
  const first = session.refreshIdentity()
  const second = session.refreshIdentity()
  assert.equal(first, second)
  assert.equal(session.getSnapshot().accessStatus, 'checking')
  await assert.rejects(session.client.request({ method: 'POST', path: '/api/v1/leads/' }, (value) => value), { kind: 'invalid-request' })
  gate.resolve(identity('accounts'))
  await first
  assert.equal(calls, 2)
  assert.equal(session.getSnapshot().identity.role, 'accounts')
  assert.equal(session.getSnapshot().accessRevision, revision + 1)
  assert.equal(session.getSnapshot().accessStatus, 'ready')
})

test('reordering unchanged permissions does not unnecessarily reset protected forms', async () => {
  let calls = 0
  const session = createDjangoSession(auth({ me: async () => identity('sales', { permissions: ++calls === 1 ? ['leads:read', 'customers:read'] : ['customers:read', 'leads:read'] }) }), {})
  await session.signIn(input)
  const revision = session.getSnapshot().accessRevision
  await session.refreshIdentity()
  assert.equal(session.getSnapshot().accessRevision, revision)
})

test('rotating access tokens re-fetches /me before retrying a safe GET', async () => {
  const seen = []
  const session = createDjangoSession(auth({ me: async (access) => { seen.push(access); return access === 'rotated-access' ? identity('accounts') : identity() } }), {
    request: async (request) => { if (request.headers.get('Authorization') === 'Bearer fixture-access') throw new ApiError('http', '', { status: 401 }); return 'server-result' },
  })
  await session.signIn(input)
  assert.equal(await session.client.request({ method: 'GET', path: '/api/v1/customers/' }, (value) => value), 'server-result')
  assert.deepEqual(seen, ['fixture-access', 'rotated-access'])
  assert.equal(session.getSnapshot().identity.role, 'accounts')
})

test('an unavailable access check blocks further work until a successful retry without fake sign-in', async () => {
  let offline = false
  const session = createDjangoSession(auth({ me: async () => { if (offline) throw new ApiError('network', 'offline'); return identity() } }), { request: async () => 'ok' })
  await session.signIn(input)
  offline = true
  await assert.rejects(session.refreshIdentity())
  assert.equal(session.getSnapshot().accessStatus, 'error')
  await assert.rejects(session.client.request({ method: 'GET', path: '/api/v1/customers/' }, (value) => value), { kind: 'invalid-request' })
  offline = false
  await session.refreshIdentity()
  assert.equal(session.getSnapshot().accessStatus, 'ready')
})

test('membership revocation cannot be repaired by rotating a JWT', async () => {
  let revoked = false
  const session = createDjangoSession(auth({ me: async () => { if (revoked) throw new ApiError('http', '', { status: 401 }); return identity() } }), {})
  await session.signIn(input)
  revoked = true
  await assert.rejects(session.refreshIdentity())
  assert.equal(session.getSnapshot().identity, null)
})

test('sign-out during an access check cannot restore a previous session', async () => {
  const gate = deferred()
  let calls = 0
  const session = createDjangoSession(auth({ me: async () => ++calls === 1 ? identity() : gate.promise }), {})
  await session.signIn(input)
  const checking = session.refreshIdentity()
  session.signOut()
  gate.resolve(identity())
  await assert.rejects(checking, { name: 'AbortError' })
  assert.equal(session.getSnapshot().identity, null)
})

test('unexpected user or organization changes in /me clear the session rather than switching scope', async () => {
  for (const next of [identity('sales', { organization: { id: 'org-b', name: 'B' } }), identity('sales', { user: { ...identity().user, id: 'different-user' } })]) {
    let calls = 0
    const session = createDjangoSession(auth({ me: async () => ++calls === 1 ? identity() : next }), {})
    await session.signIn(input)
    await assert.rejects(session.refreshIdentity())
    assert.equal(session.getSnapshot().identity, null)
  }
})

test('forbidden mutations refresh permissions but are never replayed', async () => {
  let meCalls = 0
  let mutations = 0
  const session = createDjangoSession(auth({ me: async () => ++meCalls === 1 ? identity() : identity('accounts') }), { request: async () => { mutations++; throw new ApiError('http', '', { status: 403 }) } })
  await session.signIn(input)
  await assert.rejects(session.client.request({ method: 'PATCH', path: '/api/v1/leads/one/' }, (value) => value), { status: 403 })
  assert.equal(mutations, 1)
  assert.equal(meCalls, 2)
  assert.equal(session.getSnapshot().identity.role, 'accounts')
})

test('a slow older identity response cannot overwrite permissions obtained after token rotation', async () => {
  const oldMe = deferred()
  const response = deferred()
  let meCalls = 0
  let requests = 0
  const session = createDjangoSession(auth({ me: async () => { meCalls++; return meCalls === 1 ? identity() : meCalls === 2 ? oldMe.promise : identity('accounts') } }), { request: async () => { if (++requests === 1) { await response.promise; throw new ApiError('http', '', { status: 401 }) } return 'ok' } })
  await session.signIn(input)
  const get = session.client.request({ method: 'GET', path: '/api/v1/customers/' }, (value) => value)
  const checking = session.refreshIdentity()
  response.resolve()
  await get
  oldMe.resolve(identity())
  await checking
  assert.equal(session.getSnapshot().identity.role, 'accounts')
  assert.equal(session.getSnapshot().accessStatus, 'ready')
})

test('customer retrieval uses only the confirmed detail endpoint and propagates 404 without fallback', async () => {
  const seen = []
  const service = createRecordsService({ request: async (request, decode) => { seen.push(request); if (request.path.includes('missing')) throw new ApiError('http', '', { status: 404 }); return decode(envelope(customer)) } }, 'customers')
  assert.equal((await service.retrieve(customerId)).name, customer.name)
  assert.deepEqual(seen[0], { method: 'GET', path: '/api/v1/customers/' + customerId + '/' })
  await assert.rejects(service.retrieve('missing'), { status: 404 })
  assert.equal(seen.length, 2)
})

test('supported lead relationships retain UUIDs, clear explicitly to null and reject malformed identifiers before fetch', async () => {
  const seen = []
  const service = createRecordsService({ request: async (request, decode) => { seen.push(request); return decode(envelope(lead)) } }, 'leads')
  await service.create({ name: 'Fixture lead', customer: customerId, assigned_to: identity().user.id, organization: 'forged-org' })
  assert.deepEqual(seen[0].json, { name: 'Fixture lead', customer: customerId, assigned_to: identity().user.id })
  await service.update(lead.id, { customer: '', assigned_to: null })
  assert.deepEqual(seen[1].json, { customer: null, assigned_to: null })
  assert.throws(() => service.update(lead.id, { customer: 'forged' }), { kind: 'invalid-request' })
  assert.equal(seen.length, 2)
})

test('unrelated lead edits preserve existing relationships; reassignment and unlinking remain explicit', () => {
  const values = recordValues('leads', lead)
  assert.equal(values.customer, customerId)
  assert.equal(values.assigned_to, identity().user.id)
  assert.deepEqual(validateRecord('leads', values), {})
  const unchanged = recordMutationValues('leads', { ...values, name: 'Edited lead' }, lead)
  assert.ok(!('customer' in unchanged) && !('assigned_to' in unchanged))
  const cleared = recordMutationValues('leads', { ...values, customer: '', assigned_to: '' }, lead)
  assert.equal(cleared.customer, '')
  assert.equal(cleared.assigned_to, '')
  assert.ok(validateRecord('leads', { ...values, customer: 'invalid-id' }).customer)
})

test('Django relationship-validation feedback is bounded and does not expose arbitrary diagnostics', () => {
  const error = decodeDjangoError({ success: false, error: { code: 'VALIDATION_ERROR', details: { customer: ['Invalid customer.'], assigned_to: ['Not a member of this organization.'], trace: ['private detail'] } } }, 400)
  assert.match(error.message, /Customer: Invalid customer/)
  assert.match(error.message, /Assignee: Not a member/)
  assert.doesNotMatch(error.message, /private detail/)
})

const booking = { customer: 'Fixture live customer', customerId, title: 'Fictional booking', amount: '1000', date: '2026-11-11', notes: '' }
function demoSetup(actor = identity()) {
  const values = new Map()
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  const config = { organizationId: actor.organization.id, storage, getIdentity: () => actor }
  return { storage, config, store: createDemoSalesStore(config) }
}

test('linked demo bookings persist a customer ID and immutable name snapshot without changing the financial workflow', async () => {
  const ctx = demoSetup()
  const saved = await ctx.store.createBooking(booking, 'one')
  assert.equal(saved.customerId, customerId)
  assert.equal(saved.customer, booking.customer)
  assert.equal(createDemoSalesStore(ctx.config).getSnapshot().data.bookings[0].customerId, customerId)
  await ctx.store.createBooking(booking, 'one')
  await assert.rejects(ctx.store.createBooking({ ...booking, customerId: otherCustomerId }, 'one'), /already used/)
  assert.equal(ctx.store.getSnapshot().data.bookings.length, 1)
})

test('legacy version 1 and 2 bookings without a customer ID remain readable without overwriting storage', async () => {
  const ctx = demoSetup()
  await ctx.store.createBooking({ ...booking, customerId: null }, 'old')
  const source = JSON.parse(ctx.storage.getItem(ctx.store.key))
  delete source.bookings[0].customerId
  for (const version of [1, 2]) {
    const raw = JSON.stringify({ ...source, version })
    ctx.storage.setItem(ctx.store.key, raw)
    const restored = createDemoSalesStore(ctx.config)
    assert.equal(restored.getSnapshot().data.bookings[0].customerId, null)
    assert.equal(restored.getSnapshot().data.bookings[0].customer, booking.customer)
    assert.equal(ctx.storage.getItem(ctx.store.key), raw)
  }
})

test('linking requires customer-read access and valid identifiers; a free-text demo remains available', async () => {
  const ctx = demoSetup(identity('sales', { permissions: ['deals:*', 'leads:*'] }))
  await assert.rejects(ctx.store.createBooking(booking, 'blocked'), /Customer read permission/)
  await ctx.store.createBooking({ ...booking, customerId: null }, 'free-text')
  const allowed = demoSetup()
  await assert.rejects(allowed.store.createBooking({ ...booking, customerId: 'not-a-uuid' }, 'bad'), /valid customer/)
  await allowed.store.createBooking(booking, 'valid')
  const raw = JSON.parse(allowed.storage.getItem(allowed.store.key))
  raw.bookings[0].customerId = 'corrupt'
  assert.throws(() => decodeDemoSales(JSON.stringify(raw), 'org-a'), /unavailable/)
})

test('a linked demo customer never makes a booking visible in a second organization', async () => {
  const ctx = demoSetup()
  await ctx.store.createBooking(booking, 'one')
  const other = createDemoSalesStore({ ...ctx.config, organizationId: 'org-b', getIdentity: () => identity('sales', { organization: { id: 'org-b', name: 'B' } }) })
  assert.equal(other.getSnapshot().data.bookings.length, 0)
  assert.throws(() => decodeDemoSales(ctx.storage.getItem(ctx.store.key), 'org-b'), /unavailable/)
})
