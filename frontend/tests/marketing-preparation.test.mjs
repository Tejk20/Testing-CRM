import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { createMarketingService } from '../src/features/automation/marketingService.ts'
import { loadTsx } from './helpers/load-tsx.mjs'
import { liveDestination } from '../src/features/auth/live/navigation.ts'

const reply = { success: true, data: {} }

test('the new page survives sign-in redirects only for its existing allowed roles', () => {
  for (const role of ['ceo', 'admin', 'sales', 'accounts', 'operations']) {
    const identity = { role, permissions: ['*:*'], user: { id: role, email: role + '@example.test', full_name: role }, organization: { id: 'synthetic-org', name: 'Synthetic' } }
    const destination = liveDestination(identity, '/live/marketing-performance')
    assert.equal(destination === '/live/marketing-performance', ['ceo', 'admin', 'sales'].includes(role))
  }
})

test('marketing service creation is inert and overview never calls provider APIs', async () => {
  const calls = []
  const api = createMarketingService({ request: async (request, decode) => { calls.push(request); return decode(reply) } })
  assert.equal(calls.length, 0)
  await api.overview()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].path, '/api/v1/integrations/automation/marketing/')
})

test('demo is an explicit request with the selected date range', async () => {
  let captured
  const api = createMarketingService({ request: async (request, decode) => { captured = request; return decode(reply) } })
  await api.demo('2026-11-01', '2026-11-03')
  assert.equal(captured.path, '/api/v1/integrations/automation/marketing/demo-report/')
  assert.deepEqual(captured.query, { start: '2026-11-01', end: '2026-11-03' })
})

test('audit upload uses multipart content rather than exposing files to a third party', async () => {
  let captured
  const api = createMarketingService({ request: async (request, decode) => { captured = request; return decode(reply) } })
  await api.importAudit(new File(['Address,Status Code,Content Type\n'], 'synthetic.csv', { type: 'text/csv' }))
  assert.equal(captured.method, 'POST')
  assert.equal(captured.formData.get('file').name, 'synthetic.csv')
  assert.equal(captured.path, '/api/v1/integrations/automation/marketing/audits/')
  assert.equal(captured.json, undefined)
})

test('rule preview is read-only and does not dispatch task or email actions', async () => {
  const calls = []
  const api = createMarketingService({ request: async (request, decode) => { calls.push(request); return decode(reply) } })
  await api.preview()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'GET')
  assert.match(calls[0].path, /rules\/preview\/$/)
})

test('mutations are not automatically replayed after failure', async () => {
  let calls = 0
  const api = createMarketingService({ request: async () => { calls++; throw new Error('synthetic timeout') } })
  await assert.rejects(api.configure({ website_url: 'https://example.test', ga4_property_id: '', search_console_property: '', version: 0 }))
  assert.equal(calls, 1)
})

test('initial page shows not-connected status and never invents live metrics or installs tracking', async () => {
  let requests = 0
  const session = createDjangoSession({ login: async () => ({ requires_org_selection: false, tokens: { access: 'synthetic', refresh: 'synthetic' } }), me: async () => ({ role: 'ceo', permissions: ['*:*'], user: { id: 'ceo', email: 'ceo@example.test', full_name: 'Synthetic CEO' }, organization: { id: 'synthetic-org', name: 'Synthetic' } }) }, { request: async () => { requests++; throw new Error('No render-time requests') } })
  await session.signIn({ email: 'ceo@example.test', password: 'synthetic' })
  const { MarketingPreparationPage } = await loadTsx(new URL('../src/features/automation/MarketingPreparationPage.tsx', import.meta.url))
  const markup = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SessionContext.Provider, { value: session }, createElement(MarketingPreparationPage))))
  assert.match(markup, /live analytics not connected/)
  assert.match(markup, /No tracking code has been installed/)
  assert.doesNotMatch(markup, /<script|googletagmanager|clarity\.ms|100 visitors/)
  assert.equal(requests, 0)
})
