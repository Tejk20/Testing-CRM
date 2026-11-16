import assert from 'node:assert/strict'
import test from 'node:test'
import { demoWorkspace } from '../src/config/workspace.ts'
import { createApiClient } from '../src/lib/api/client.ts'
import { ApiError, toServiceError } from '../src/lib/api/errors.ts'
import { createApiDashboardService } from '../src/features/dashboard/services/apiDashboardService.ts'
import { decodeDashboardResponse } from '../src/features/dashboard/services/dashboardResponse.ts'
import { mockDashboardService } from '../src/features/dashboard/services/mockDashboardService.ts'

// Reserved domain and synthetic paths below are transport fixtures, not proposed backend endpoints.
const origin = 'https://transport.invalid'
const request = { path: '/transport-fixture', method: 'GET' }
const identity = (value) => value
const hasKind = (kind) => (error) => error instanceof ApiError && error.kind === kind

test('client creation does not send requests or require live configuration', async () => {
  let calls = 0
  const client = createApiClient({ baseUrl: '', fetchImpl: async () => { calls++; return Response.json({}) } })
  assert.equal(calls, 0)
  await assert.rejects(client.request(request, identity), hasKind('configuration'))
  assert.equal(calls, 0)
  assert.equal((await mockDashboardService.load(demoWorkspace.scope)).totals.transactions, 854)
})

test('JSON requests encode query values, use the configured origin and require decoding', async () => {
  let captured
  const client = createApiClient({ baseUrl: `${origin}/`, fetchImpl: async (url, init) => {
    captured = { url, init }
    return Response.json({ count: 3 })
  } })
  const count = await client.request({
    path: '/transport-fixture', method: 'POST', json: { name: 'SunRaj' },
    query: { count: 0, enabled: false, name: 'A & B', absent: null },
  }, (payload) => {
    assert.equal(typeof payload.count, 'number')
    return payload.count
  })
  assert.equal(count, 3)
  assert.equal(captured.url.origin, origin)
  assert.equal(captured.url.searchParams.get('name'), 'A & B')
  assert.equal(captured.url.searchParams.get('count'), '0')
  assert.equal(captured.url.searchParams.get('enabled'), 'false')
  assert.equal(captured.url.searchParams.has('absent'), false)
  assert.equal(captured.init.headers.get('Content-Type'), 'application/json')
  assert.equal(captured.init.headers.get('Accept'), 'application/json')
  assert.equal(captured.init.body, '{"name":"SunRaj"}')
  assert.equal(captured.init.credentials, undefined)
})

test('multipart upload transport lets the browser supply the boundary', async () => {
  const form = new FormData()
  form.set('fixtureFile', new File(['test'], 'report.xlsx'))
  let captured
  const client = createApiClient({ baseUrl: origin, fetchImpl: async (_url, init) => {
    captured = init
    return Response.json({})
  } })
  await client.request({ path: request.path, method: 'POST', formData: form, headers: { 'Content-Type': 'multipart/form-data' } }, identity)
  assert.equal(captured.body, form)
  assert.equal(captured.headers.has('Content-Type'), false)
})

test('invalid origins and unbound cross-origin paths never reach fetch', async () => {
  let calls = 0
  const fetchImpl = async () => { calls++; return Response.json({}) }
  for (const baseUrl of ['', 'not-an-origin', 'ftp://transport.invalid', `${origin}/prefix`, `${origin}?secret=x`, 'https://user:password@transport.invalid']) {
    await assert.rejects(createApiClient({ baseUrl, fetchImpl }).request(request, identity), hasKind('configuration'))
  }
  const client = createApiClient({ baseUrl: origin, fetchImpl })
  for (const path of ['', '//other.invalid/fixture', 'https://other.invalid/fixture', '/\\other.invalid', '/fixture#fragment']) {
    await assert.rejects(client.request({ ...request, path }, identity), hasKind('invalid-request'))
  }
  assert.equal(calls, 0)
})

test('invalid timeouts and ambiguous request bodies fail before transport', async () => {
  let calls = 0
  const fetchImpl = async () => { calls++; return Response.json({}) }
  for (const timeoutMs of [0, -1, NaN, Infinity, 2 ** 31]) {
    await assert.rejects(createApiClient({ baseUrl: origin, timeoutMs, fetchImpl }).request(request, identity), hasKind('configuration'))
  }
  const client = createApiClient({ baseUrl: origin, fetchImpl })
  await assert.rejects(client.request({ ...request, json: {} }, identity), hasKind('invalid-request'))
  await assert.rejects(client.request({ ...request, method: 'POST', json: {}, formData: new FormData() }, identity), hasKind('invalid-request'))
  const circular = {}
  circular.self = circular
  await assert.rejects(client.request({ ...request, method: 'POST', json: circular }, identity), hasKind('invalid-request'))
  assert.equal(calls, 0)
})

test('HTTP failures retain status and safe recovery advice without automatic retries', async () => {
  for (const [status, retryable] of [[401, false], [403, false], [404, false], [422, false], [429, true], [500, true]]) {
    let calls = 0
    const client = createApiClient({ baseUrl: origin, fetchImpl: async () => {
      calls++
      return new Response('private server diagnostic', { status })
    } })
    await assert.rejects(client.request(request, identity), (error) => {
      assert.equal(error.kind, 'http')
      assert.equal(error.status, status)
      assert.equal(toServiceError(error).retryable, retryable)
      assert.equal(toServiceError(error).message.includes('private'), false)
      return true
    })
    assert.equal(calls, 1)
  }
})

test('network failures are distinct from malformed JSON and rejected decoders', async () => {
  const network = createApiClient({ baseUrl: origin, fetchImpl: async () => { throw new TypeError('private network diagnostic') } })
  await assert.rejects(network.request(request, identity), hasKind('network'))
  for (const response of [
    new Response('<html>not JSON</html>', { headers: { 'Content-Type': 'text/html' } }),
    new Response('{broken', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const client = createApiClient({ baseUrl: origin, fetchImpl: async () => response })
    await assert.rejects(client.request(request, identity), hasKind('invalid-response'))
  }
  const client = createApiClient({ baseUrl: origin, fetchImpl: async () => Response.json({}) })
  await assert.rejects(client.request(request, () => { throw new Error('wrong shape') }), hasKind('invalid-response'))
})

test('caller cancellation is preserved and timeouts have a distinct error kind', async () => {
  let calls = 0
  const fetchImpl = async (_url, init) => {
    calls++
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }))
  }
  const client = createApiClient({ baseUrl: origin, fetchImpl })
  const before = new AbortController()
  before.abort()
  await assert.rejects(client.request(request, identity, { signal: before.signal }), { name: 'AbortError' })
  assert.equal(calls, 0)
  const during = new AbortController()
  const reason = new Error('caller stopped the request')
  const pending = client.request(request, identity, { signal: during.signal })
  during.abort(reason)
  await assert.rejects(pending, (error) => error === reason)
  await assert.rejects(client.request({ ...request, timeoutMs: 5 }, identity), hasKind('timeout'))
})

test('empty success bodies are passed to an explicit decoder', async () => {
  const client = createApiClient({ baseUrl: origin, fetchImpl: async () => new Response(null, { status: 204 }) })
  assert.equal(await client.request(request, (payload) => payload === undefined), true)
})

test('cancelling while reading a body cannot resolve with a successful result', async () => {
  let markBodyStarted
  let finishBody
  const bodyStarted = new Promise((resolve) => { markBodyStarted = resolve })
  const client = createApiClient({ baseUrl: origin, fetchImpl: async () => ({
    ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/json' }),
    json: () => {
      markBodyStarted()
      return new Promise((resolve) => { finishBody = resolve })
    },
  }) })
  const controller = new AbortController()
  const pending = client.request(request, identity, { signal: controller.signal })
  await bodyStarted
  controller.abort()
  finishBody({ value: 'late result' })
  await assert.rejects(pending, { name: 'AbortError' })
})

test('dashboard adapters require bindings, map envelopes and preserve authoritative analytical values', async () => {
  const sample = await mockDashboardService.load(demoWorkspace.scope)
  sample.source.kind = 'api'
  sample.source.label = 'Contract test fixture'
  // Deliberately different from local demo calculations: transport must not recalculate results.
  sample.totals.sales = 42
  let queryPassedToBinding
  const client = createApiClient({ baseUrl: origin, fetchImpl: async () => Response.json({ fixtureResult: sample }) })
  const service = createApiDashboardService({
    client,
    buildRequest: (query) => { queryPassedToBinding = query; return request },
    mapResponse: (payload) => payload.fixtureResult,
  })
  const result = await service.load(demoWorkspace.scope)
  assert.equal(queryPassedToBinding, demoWorkspace.scope)
  assert.equal(result.totals.sales, 42)
  assert.equal(result.source.kind, 'api')
})

test('dashboard response validation rejects scope, filter, role and metric mismatches', async () => {
  const sample = await mockDashboardService.load(demoWorkspace.scope)
  const invalidResults = [
    { ...sample, workspace: { ...sample.workspace, workspaceId: 'other-workspace' } },
    { ...sample, workspace: { ...sample.workspace, companyId: 'other-company' } },
    { ...sample, selectedVerticalId: 'visa' },
    { ...sample, role: 'sales' },
    { ...sample, totals: { ...sample.totals, sales: '14919685' } },
    { ...sample, currency: 'rupees' },
    { ...sample, verticals: [{ ...sample.verticals[0], profit: Infinity }] },
    { ...sample, coverage: undefined },
  ]
  for (const payload of invalidResults) {
    assert.throws(() => decodeDashboardResponse(payload, demoWorkspace.scope), hasKind('invalid-response'))
  }
  const empty = { ...sample, verticals: [], insights: [], totals: { sales: null, profit: null, transactions: null, marginPercent: null } }
  assert.equal(decodeDashboardResponse(empty, demoWorkspace.scope), empty)
})

test('unknown errors expose generic text rather than internal diagnostics', () => {
  const error = toServiceError(new Error('private diagnostic'))
  assert.equal(error.kind, 'unknown')
  assert.equal(error.retryable, true)
  assert.equal(error.message.includes('private'), false)
})
