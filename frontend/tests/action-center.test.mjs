import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { createActionService } from '../src/features/automation/actionService.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

test('action centre initial render never invents task counts or sends a request', async () => {
  const { ActionCenter } = await loadTsx(new URL('../src/features/automation/ActionCenter.tsx', import.meta.url))
  let requests = 0
  const session = createDjangoSession({ login: async () => ({ requires_org_selection: false, tokens: { access: 'synthetic', refresh: 'synthetic' } }), me: async () => ({ role: 'ceo', permissions: ['*:*'], user: { id: 'synthetic-ceo', email: 'ceo@example.test', full_name: 'Synthetic CEO' }, organization: { id: 'synthetic-org', name: 'Synthetic' } }) }, { request: async () => { requests++; throw new Error('No render-time requests') } })
  await session.signIn({ email: 'ceo@example.test', password: 'synthetic' })
  const markup = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SessionContext.Provider, { value: session }, createElement(ActionCenter, { collapsible: true }))))
  assert.match(markup, /<details(?![^>]*\bopen=)[^>]*><summary[^>]*>.*Assign and track tasks/)
  assert.match(markup, /Loading your action list/)
  assert.doesNotMatch(markup, />Create task<|>Mark task complete</)
  assert.equal(requests, 0)
})

test('automatic action polling is read only; task creation carries a stable idempotency key', async () => {
  const calls = []
  const api = createActionService({ request: async (req, decode) => { calls.push(req); return decode({ success: true, data: {} }) } })
  await api.overview()
  assert.equal(calls[0].method, 'GET')
  const input = { title: 'Synthetic task', department: 'sales', due_at: '2026-11-20T10:00:00Z', assigned_to_id: null, idempotency_key: '11111111-1111-4111-8111-111111111111' }
  await api.create(input)
  assert.deepEqual(calls[1].json, input)
  assert.equal(calls[1].method, 'POST')
  assert.equal(calls.length, 2)
})

test('task update includes the observed version and is never automatically retried', async () => {
  const calls = []
  const api = createActionService({ request: async (req) => { calls.push(req); throw new Error('conflict') } })
  await assert.rejects(api.update({ id: 'synthetic', version: 3 }, 'complete'))
  assert.deepEqual(calls[0].json, { operation: 'complete', version: 3 })
  assert.equal(calls.length, 1)
})

test('completing a source follow-up uses the existing Sales API', async () => {
  let captured
  const api = createActionService({ request: async (req, decode) => { captured = req; return decode({ success: true, data: {} }) } })
  await api.completeFollowup({ source_id: '11111111-1111-4111-8111-111111111111' })
  assert.equal(captured.path, '/api/v1/followups/11111111-1111-4111-8111-111111111111/complete/')
  assert.deepEqual(captured.json, {})
})
