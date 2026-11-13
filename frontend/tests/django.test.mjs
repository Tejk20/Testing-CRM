import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiClient } from '../src/lib/api/client.ts'
import { ApiError } from '../src/lib/api/errors.ts'
import { decodeDjangoError, decodeDjangoPage, djangoErrorMessage, unwrapDjango } from '../src/lib/api/django.ts'
import { createDjangoAuthService, decodeIdentity } from '../src/features/auth/live/service.ts'
import { createDjangoSession, hasPermission } from '../src/features/auth/live/session.ts'
import { validateLiveRegistration } from '../src/features/auth/live/validation.ts'
import { createRecordsService, decodeRecord } from '../src/features/records/service.ts'
import { recordValues, validateRecord } from '../src/features/records/fields.ts'

const identity = { user: { id: 'user-a', email: 'owner@example.test', full_name: 'Owner' },
  organization: { id: 'org-a', name: 'Organization A' }, role: 'ceo', permissions: ['*:*'] }
const tokens = { access: 'fixture-access', refresh: 'fixture-refresh' }
const customer = { id: 'customer-a', name: 'Customer', email: '', phone: '', company_name: '', gst_number: '', address: '', notes: '', created_at: '2026-11-06T00:00:00Z', updated_at: '2026-11-06T00:00:00Z' }
const lead = { id: 'lead-a', name: 'Lead', email: '', phone: '', source: '', status: 'new', estimated_value: '123.45', assigned_to: null, customer: null, created_at: customer.created_at, updated_at: customer.updated_at }
const envelope = (data) => ({ success: true, data })
const authFixture = (overrides = {}) => ({
  login: async () => ({ requires_org_selection: false, tokens }),
  register: async () => ({ organization: identity.organization, tokens }),
  refresh: async () => ({ access: 'rotated-access', refresh: 'rotated-refresh' }),
  me: async () => identity, ...overrides,
})

test('Django envelope and /me decoders reject incomplete or unwrapped responses', () => {
  assert.deepEqual(decodeIdentity(envelope(identity)), identity)
  assert.throws(() => unwrapDjango(identity), { kind: 'invalid-response' })
  assert.throws(() => decodeIdentity(envelope({ ...identity, role: 'unknown' })), { kind: 'invalid-response' })
  assert.throws(() => decodeIdentity(envelope({ ...identity, permissions: [42] })), { kind: 'invalid-response' })
})

test('Django errors expose confirmed codes and bounded serializer feedback, not arbitrary diagnostics', async () => {
  const error = decodeDjangoError({ success: false, error: { code: 'VALIDATION_ERROR', details: { email: ['Already in use.'], private_trace: ['secret'] } } }, 400)
  assert.match(djangoErrorMessage(error), /Email: Already in use/)
  assert.doesNotMatch(djangoErrorMessage(error), /secret/)
  assert.match(djangoErrorMessage(decodeDjangoError({ success: false, error: { code: 'MODULE_NOT_LICENSED', message: 'private' } }, 403)), /plan/)
  let calls = 0
  const client = createApiClient({ baseUrl: 'https://django.invalid', decodeError: decodeDjangoError, fetchImpl: async () => {
    calls++
    return Response.json({ success: false, error: { code: 'INVALID_CREDENTIALS' } }, { status: 401 })
  } })
  await assert.rejects(client.request({ path: '/api/v1/auth/login/', method: 'POST', json: {} }, unwrapDjango), (cause) => {
    assert.match(djangoErrorMessage(cause), /email or password/)
    return true
  })
  assert.equal(calls, 1)
})

test('auth adapter uses exact Django paths, request fields, token envelopes and Bearer header', async () => {
  const requests = []
  const client = createApiClient({ baseUrl: 'https://django.invalid', fetchImpl: async (url, init) => {
    requests.push({ path: url.pathname, init })
    if (url.pathname.endsWith('/me/')) return Response.json(envelope(identity))
    if (url.pathname.endsWith('/refresh/')) return Response.json(envelope(tokens))
    if (url.pathname.endsWith('/register-organization/')) return Response.json(envelope({ organization: identity.organization, tokens }), { status: 201 })
    return Response.json(envelope({ requires_org_selection: true, organizations: [identity.organization] }))
  } })
  const auth = createDjangoAuthService(client)
  assert.equal((await auth.login({ email: identity.user.email, password: 'synthetic-input' })).requires_org_selection, true)
  await auth.register({ organization_name: 'A', full_name: 'Owner', email: identity.user.email, password: 'synthetic-input' })
  await auth.refresh('old-refresh')
  await auth.me('access-value')
  assert.deepEqual(requests.map((item) => item.path), ['/api/v1/auth/login/', '/api/v1/auth/register-organization/', '/api/v1/auth/refresh/', '/api/v1/auth/me/'])
  assert.deepEqual(JSON.parse(requests[2].init.body), { refresh: 'old-refresh' })
  assert.equal(requests[3].init.headers.get('Authorization'), 'Bearer access-value')
})

test('session establishes identity only after /me succeeds and never exposes tokens in snapshots', async () => {
  const session = createDjangoSession(authFixture(), { request: async () => null })
  await session.signIn({ email: 'x@example.test', password: 'synthetic-input' })
  assert.equal(session.getSnapshot().identity.organization.id, 'org-a')
  assert.doesNotMatch(JSON.stringify(session.getSnapshot()), /fixture-access|fixture-refresh/)
  session.signOut()
  assert.equal(session.getSnapshot().identity, null)
  const denied = createDjangoSession(authFixture({ me: async () => { throw new ApiError('http', '', { status: 401 }) } }), {})
  await assert.rejects(denied.signIn({ email: 'x', password: 'x' }))
  assert.equal(denied.getSnapshot().identity, null)
})

test('organization-selection response grants no session; selected organization is submitted on another login', async () => {
  const seen = []
  const session = createDjangoSession(authFixture({ login: async (input) => {
    seen.push(input)
    return input.organization_id ? { requires_org_selection: false, tokens } : { requires_org_selection: true, organizations: [identity.organization] }
  } }), {})
  const result = await session.signIn({ email: 'x', password: 'x' })
  assert.equal(result.requires_org_selection, true)
  assert.equal(session.getSnapshot().identity, null)
  await session.signIn({ email: 'x', password: 'new-input', organization_id: 'org-a' })
  assert.equal(seen[1].organization_id, 'org-a')
  assert.equal(session.getSnapshot().identity.organization.id, 'org-a')
})

test('pending authentication cannot restore a session after sign-out', async () => {
  let finish
  const session = createDjangoSession(authFixture({ me: () => new Promise((resolve) => { finish = resolve }) }), {})
  const pending = session.signIn({ email: 'x', password: 'x' })
  await Promise.resolve()
  session.signOut()
  finish(identity)
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(session.getSnapshot().identity, null)
})

test('registration distinguishes a created organization from a failed subsequent /me request', async () => {
  const session = createDjangoSession(authFixture({ me: async () => { throw new Error('offline') } }), {})
  const result = await session.register({ organization_name: 'A', email: 'x', full_name: 'X', password: 'x' })
  assert.equal(result.connected, false)
  assert.equal(result.organization.name, 'Organization A')
  assert.equal(session.getSnapshot().identity, null)
})

test('concurrent GET failures share one rotating refresh and retry with the new access token', async () => {
  let refreshes = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const auth = authFixture({ refresh: async () => { refreshes++; await gate; return { access: 'new-access', refresh: 'new-refresh' } } })
  const session = createDjangoSession(auth, { request: async (request) => {
    if (request.headers.get('Authorization') === 'Bearer fixture-access') throw new ApiError('http', '', { status: 401 })
    return request.headers.get('Authorization')
  } })
  await session.signIn({ email: 'x', password: 'x' })
  const first = session.client.request({ path: '/api/v1/customers/', method: 'GET' }, (x) => x)
  const second = session.client.request({ path: '/api/v1/leads/', method: 'GET' }, (x) => x)
  await new Promise((resolve) => setTimeout(resolve, 0))
  release()
  assert.deepEqual(await Promise.all([first, second]), ['Bearer new-access', 'Bearer new-access'])
  assert.equal(refreshes, 1)
})

test('expired mutations are never replayed and clear the local session', async () => {
  let calls = 0
  let refreshes = 0
  const session = createDjangoSession(authFixture({ refresh: async () => { refreshes++; return tokens } }), {
    request: async () => { calls++; throw new ApiError('http', '', { status: 401 }) },
  })
  await session.signIn({ email: 'x', password: 'x' })
  await assert.rejects(session.client.request({ path: '/api/v1/customers/', method: 'POST', json: {} }, (x) => x))
  assert.equal(calls, 1)
  assert.equal(refreshes, 0)
  assert.equal(session.getSnapshot().identity, null)
})

test('failed refresh clears identity; forbidden licensed requests retain the session', async () => {
  const session = createDjangoSession(authFixture({ refresh: async () => { throw new Error('offline') } }), { request: async () => { throw new ApiError('http', '', { status: 401 }) } })
  await session.signIn({ email: 'x', password: 'x' })
  await assert.rejects(session.client.request({ path: '/api/v1/customers/', method: 'GET' }, (x) => x))
  assert.equal(session.getSnapshot().identity, null)
  const forbidden = createDjangoSession(authFixture(), { request: async () => { throw new ApiError('http', '', { status: 403 }) } })
  await forbidden.signIn({ email: 'x', password: 'x' })
  await assert.rejects(forbidden.client.request({ path: '/api/v1/leads/', method: 'GET' }, (x) => x))
  assert.ok(forbidden.getSnapshot().identity)
})

test('sign-out aborts in-flight data requests', async () => {
  let capturedSignal
  const session = createDjangoSession(authFixture(), { request: async (_request, _decode, options) => {
    capturedSignal = options.signal
    return new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }))
  } })
  await session.signIn({ email: 'x', password: 'x' })
  const pending = session.client.request({ path: '/api/v1/customers/', method: 'GET' }, (x) => x)
  session.signOut()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(capturedSignal.aborted, true)
})

test('permissions use the backend wildcard format and deny absent capabilities', () => {
  assert.equal(hasPermission(identity, 'customers', 'create'), true)
  const accounts = { ...identity, permissions: ['customers:read', 'invoices:*'] }
  assert.equal(hasPermission(accounts, 'customers', 'read'), true)
  assert.equal(hasPermission(accounts, 'leads', 'create'), false)
})

test('record services use confirmed pagination/status filters and allowlisted mutation fields', async () => {
  const requests = []
  const client = { request: async (request, decode) => {
    requests.push(request)
    return decode(envelope(request.method === 'GET' ? { count: 1, next: null, previous: null, results: [lead] } : lead))
  } }
  const service = createRecordsService(client, 'leads')
  const page = await service.list(2, 'qualified')
  assert.equal(page.results[0].estimated_value, '123.45')
  await service.create({ name: 'A', organization: 'forged' })
  assert.throws(() => service.create({ name: 'A', assigned_to: 'forged' }), { kind: 'invalid-request' })
  await service.update('lead-a', { status: 'won' })
  assert.deepEqual(requests[0].query, { page: 2, page_size: 20, status: 'qualified' })
  assert.deepEqual(requests[1].json, { name: 'A' })
  assert.equal(requests[2].path, '/api/v1/leads/lead-a/')
  assert.equal(requests[2].method, 'PATCH')
  assert.throws(() => decodeRecord('leads', { ...lead, estimated_value: 123.45 }), { kind: 'invalid-response' })
  assert.throws(() => decodeDjangoPage(envelope({ count: '1', next: null, previous: null, results: [] }), (x) => x), { kind: 'invalid-response' })
})

test('record and registration validators reflect confirmed field constraints', () => {
  const values = recordValues('customers', customer)
  assert.deepEqual(validateRecord('customers', values), {})
  assert.ok(validateRecord('customers', { ...values, name: ' ' }).name)
  assert.ok(validateRecord('leads', { ...recordValues('leads'), name: 'A', estimated_value: '1.234' }).estimated_value)
  assert.deepEqual(validateLiveRegistration({ organization_name: 'A', full_name: 'Owner', email: 'owner@example.test', password: 'synthetic-strong-input', confirmPassword: 'synthetic-strong-input' }), {})
})
