import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import { parseSync } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { createCeoCrmService, consistentPipeline, leadStatusDrilldown } from '../src/features/dashboard/live/crmMetrics.ts'
import { createRecordsService, decodeRecord } from '../src/features/records/service.ts'
import { navigationContext } from '../src/layouts/navigationContext.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

const ui = (name) => loadTsx(new URL('../src/' + name, import.meta.url))
const identity = (role = 'ceo', permissions = ['*:*']) => ({ role, permissions, organization: { id: 'org-a', name: 'Fictional organization' }, user: { id: role, full_name: role, email: role + '@example.test' } })
async function sessionFor(role = 'ceo') {
  const session = createDjangoSession({ login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }), me: async () => identity(role) }, { request() { throw new Error('SSR must not request an API') } })
  await session.signIn({ email: role + '@example.test', password: 'fixture' })
  return session
}
function render(session, element, route = '/live/dashboard') {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [route] }, createElement(SessionContext.Provider, { value: session }, element)))
}
const visibleText = (markup) => markup.replace(/<[^>]*>/g, ' ')

test('static frontend UI text uses Prospect while technical Lead contracts and legacy paths remain allowed', async () => {
  const violations = []
  async function inspect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory)
      if (entry.isDirectory()) { await inspect(path); continue }
      if (!/\.tsx?$/.test(entry.name)) continue
      const source = await readFile(path, 'utf8'), parsed = parseSync(path.pathname, source)
      assert.equal(parsed.errors.length, 0, path.pathname)
      function visit(node, parent) {
        const text = node.type === 'TemplateElement' ? node.value.cooked ?? node.value.raw : ['Literal', 'StringLiteral', 'JSXText'].includes(node.type) && typeof node.value === 'string' ? node.value : null
        if (text !== null && /\bleads?\b/i.test(text)) {
          const value = text.trim()
          const publicAttribute = parent?.type === 'JSXAttribute' && /^(label|title|description|placeholder|aria-label|alt)$/.test(parent.name.name)
          const technical = node.type !== 'JSXText' && !publicAttribute && (value === 'leads' || /^leads:(read|create|update|delete|\*)$/.test(value)
            || /^\/[^\s]*\bleads\b[^\s]*$/.test(value) || value === 'lead-status-filter')
          if (!technical) violations.push(path.pathname + ':' + source.slice(0, node.start).split('\n').length + ' ' + value)
        }
        for (const value of Object.values(node)) {
          if (Array.isArray(value)) value.filter((item) => item && typeof item.type === 'string').forEach((child) => visit(child, node))
          else if (value && typeof value.type === 'string') visit(value, node)
        }
      }
      visit(parsed.program)
    }
  }
  await inspect(new URL('../src/', import.meta.url))
  assert.deepEqual(violations, [], 'Public UI copy must not use the backend entity name')
})

test('CEO loading metrics and links display Prospect labels without changing the dashboard structure', async () => {
  const { CeoCrmSummary } = await ui('features/dashboard/live/CeoCrmSummary.tsx')
  const markup = render(await sessionFor(), createElement(CeoCrmSummary))
  for (const text of ['Live prospects', 'Live open prospects', 'Live won prospects', 'Loading live prospect pipeline', 'Open live prospects']) assert.ok(visibleText(markup).includes(text))
  assert.doesNotMatch(visibleText(markup), /\bleads?\b/i)
  assert.match(markup, /grid gap-4 sm:grid-cols-2 xl:grid-cols-4/)
  assert.match(markup, /href="\/live\/sales\/leads"/, 'Existing drill-down routes remain compatible')
})

test('Sales summaries, Prospect Master, filters and legacy-route breadcrumbs share Prospect terminology', async () => {
  const session = await sessionFor('sales')
  const { LiveSalesRecords } = await ui('features/sales/workspace/LiveSalesRecords.tsx')
  const { RecordsPage } = await ui('features/records/RecordsPage.tsx')
  const summaries = render(session, createElement(LiveSalesRecords), '/live/sales')
  assert.match(visibleText(summaries), /Live prospects/); assert.match(visibleText(summaries), /Live new prospects/)
  for (const route of ['/live/sales/leads', '/live/sales/prospects']) {
    const markup = render(session, createElement(RecordsPage, { kind: 'leads', customerLinkMode: 'booking' }), route)
    assert.match(visibleText(markup), /Prospect Master/); assert.match(visibleText(markup), /Add prospect/)
    assert.match(markup, /Search this prospect page/); assert.doesNotMatch(visibleText(markup), /\bleads?\b/i)
    assert.equal(navigationContext(route).title, 'Prospect Master')
  }
})

test('CEO values, five statuses, seven API requests and permission resource remain unchanged', async () => {
  const calls = [], counts = { new: 30, contacted: 20, qualified: 10, won: 8, lost: 2 }
  const client = { async request(request, decode) { calls.push(request); return decode({ success: true, data: { count: request.path.includes('customers') ? 120 : request.query.status ? counts[request.query.status] : 70, results: [], next: null, previous: null } }) } }
  const data = await createCeoCrmService(client).load(identity())
  assert.equal(data.leads.value, 70); assert.equal(data.customers.value, 120)
  assert.deepEqual(data.pipeline.value, counts); assert.equal(consistentPipeline(data), true)
  assert.equal(calls.length, 7); assert.ok(calls.every((call) => call.method === 'GET' && ['/api/v1/customers/', '/api/v1/leads/'].includes(call.path)))
  for (const status of Object.keys(counts)) assert.equal(leadStatusDrilldown(status), '/live/sales/leads?status=' + status)
  calls.length = 0
  const restricted = await createCeoCrmService(client).load(identity('ceo', ['customers:read']))
  assert.equal(restricted.leads.state, 'restricted'); assert.match(restricted.leads.message, /prospect-read/)
  assert.doesNotMatch(restricted.leads.message, /\bleads?\b/i)
  assert.equal(calls.length, 1, 'Prospect wording must not grant leads:read permission')
})

test('record content, names, IDs and /leads/ contracts are preserved rather than globally renamed', async () => {
  const record = { id: 'lead-a', name: 'Lead Logistics', email: '', phone: '', source: 'Team Lead referral', status: 'new', estimated_value: '123.45', customer: null, assigned_to: null, created_at: '2026-11-16T12:00:00Z', updated_at: '2026-11-16T12:00:00Z' }
  const calls = [], service = createRecordsService({ async request(request, decode) { calls.push(request); return decode({ success: true, data: record }) } }, 'leads')
  assert.equal(await service.retrieve(record.id), record)
  await service.update(record.id, { name: 'Team Lead Consulting', source: record.source })
  assert.equal(calls[0].path, '/api/v1/leads/lead-a/'); assert.equal(calls[1].method, 'PATCH')
  assert.deepEqual(calls[1].json, { name: 'Team Lead Consulting', source: 'Team Lead referral' })
  assert.throws(() => decodeRecord('leads', { ...record, status: 'invalid' }), { kind: 'invalid-response', message: 'Invalid prospect.' })
})
