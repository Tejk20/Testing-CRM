import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

async function fixture(role) {
  let requests = 0
  const session = createDjangoSession({
    login: async () => ({ requires_org_selection: false, tokens: { access: 'synthetic', refresh: 'synthetic' } }),
    me: async () => ({ role, permissions: ['*:*'], user: { id: role, email: role + '@example.test', full_name: role }, organization: { id: 'synthetic-org', name: 'Synthetic organization' } }),
  }, { request: async () => { requests++; throw new Error('Rendering cannot contact the backend') } })
  await session.signIn({ email: role + '@example.test', password: 'synthetic' })
  return { session, requests: () => requests }
}

test('embedded Gmail is visible to each workspace role and stays inert until opened', async () => {
  const { EmbeddedEmailPanel } = await loadTsx(new URL('../src/features/automation/EmbeddedEmailPanel.tsx', import.meta.url))
  for (const role of ['ceo', 'sales', 'accounts']) {
    const f = await fixture(role)
    const markup = renderToStaticMarkup(createElement(SessionContext.Provider, { value: f.session }, createElement(EmbeddedEmailPanel)))
    assert.match(markup, /Gmail &amp; email automation/)
    assert.match(markup, /Open Gmail/)
    assert.match(markup, /aria-expanded="false"/)
    assert.doesNotMatch(markup, /Send once|Connect my Gmail/)
    assert.equal(f.requests(), 0)
  }
})

test('embedded workspace has no duplicate page heading and requires a preview before sending', async () => {
  const { AutomationWorkspace } = await loadTsx(new URL('../src/features/automation/AutomationWorkspace.tsx', import.meta.url))
  const f = await fixture('sales')
  const markup = renderToStaticMarkup(createElement(SessionContext.Provider, { value: f.session }, createElement(AutomationWorkspace, {
    embedded: true, context: { recordId: '11111111-1111-4111-8111-111111111111', name: '<script>test</script>', templateKey: 'prospect_followup_v1' },
  })))
  assert.doesNotMatch(markup, /<h1|<script>|Send once/)
  assert.match(markup, /&lt;script&gt;test&lt;\/script&gt;/)
  assert.match(markup, /Prepare personalized follow-up/)
  assert.match(markup, /Save &amp; preview without sending/)
  assert.match(markup, /Show inbox \(0\)/)
  assert.match(markup, /Show send history \(0\)/)
  assert.match(markup, /messages hidden/)
  assert.doesNotMatch(markup, /No cached inbox messages/)
  assert.equal(f.requests(), 0)
})
