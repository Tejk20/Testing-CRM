import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { createSecureUuid, createRecordIdProvider, SecureIdError } from '../src/lib/browser/uuid.ts'
import { combineAbortSignals, throwIfAborted } from '../src/lib/browser/abort.ts'
import { copyJsonValue, runBrowserExclusive } from '../src/lib/browser/data.ts'
import { createApiClient } from '../src/lib/api/client.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { DemoSalesContext } from '../src/features/sales/workflow/context.ts'
import { createDemoSalesStore, workflowErrorMessage } from '../src/features/sales/workflow/store.ts'
import { selectCeoPerformance } from '../src/features/dashboard/live/ceoPerformance.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

const uuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const randomBytes = { getRandomValues(bytes) { for (let index = 0; index < bytes.length; index++) bytes[index] = index; return bytes } }
async function without(object, property, operation) {
  const descriptor = Object.getOwnPropertyDescriptor(object, property)
  Object.defineProperty(object, property, { value: undefined, configurable: true, writable: true })
  try { return await operation() } finally { if (descriptor) Object.defineProperty(object, property, descriptor); else delete object[property] }
}
const identity = (role = 'sales', id = role + '-user') => ({ role, permissions: role === 'sales' ? ['deals:*', 'leads:*', 'customers:read'] : ['*:*'], organization: { id: 'org-a', name: 'Fictional organization' }, user: { id, email: id + '@example.test', full_name: id } })
function workflow() {
  let actor = identity()
  const saved = new Map()
  const config = { organizationId: 'org-a', getIdentity: () => actor, now: () => new Date('2026-11-13T12:00:00Z'), storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) } }
  return { store: createDemoSalesStore(config), config, saved, setActor: (value) => { actor = value } }
}
const booking = { customer: 'Fictional customer', title: 'Fictional service', amount: '1000', date: '2026-11-01', notes: '' }

test('native UUID generation is preferred and preserves the Crypto method receiver', () => {
  let fallback = 0
  const source = { randomUUID() { assert.equal(this, source); return uuid }, getRandomValues() { fallback++; throw new Error('should not run') } }
  assert.equal(createSecureUuid(source), uuid)
  assert.equal(fallback, 0)
})
test('LAN-style crypto without randomUUID generates RFC UUID v4 bytes/version/variant correctly', () => {
  assert.equal(createSecureUuid(randomBytes), '00010203-0405-4607-8809-0a0b0c0d0e0f')
  assert.match(createSecureUuid({ getRandomValues(bytes) { bytes.fill(255); return bytes } }), v4)
})
test('unavailable, throwing or invalid native UUID generation can use secure getRandomValues', () => {
  for (const randomUUID of [undefined, () => { throw new Error('blocked') }, () => 'invalid']) assert.match(createSecureUuid({ ...randomBytes, randomUUID }), v4)
})
test('missing or blocked secure entropy fails clearly without a weak fallback or leaked diagnostics', () => {
  for (const source of [null, {}, { getRandomValues() { throw new Error('private diagnostic') } }]) {
    assert.throws(() => createSecureUuid(source), (cause) => {
      assert.ok(cause instanceof SecureIdError)
      assert.match(workflowErrorMessage(cause), /cannot securely create record IDs/)
      assert.doesNotMatch(workflowErrorMessage(cause), /private diagnostic/)
      return true
    })
  }
})
test('creating a form ID provider does not request entropy; successful retries keep one ID', () => {
  let calls = 0
  const getId = createRecordIdProvider(() => { calls++; return uuid })
  assert.equal(calls, 0)
  assert.equal(getId(), uuid)
  assert.equal(getId(), uuid)
  assert.equal(calls, 1)
})
test('a blocked generator does not cache a weak ID and can be retried after capability recovery', () => {
  let supported = false
  const getId = createRecordIdProvider(() => createSecureUuid(supported ? randomBytes : null))
  assert.throws(getId, SecureIdError)
  supported = true
  assert.match(getId(), v4)
})
test('secure-ID failure occurs before any booking mutation or existing storage overwrite', async () => {
  const ctx = workflow()
  await ctx.store.createBooking(booking, 'legacy-booking')
  const before = ctx.config.storage.getItem(ctx.store.key)
  const getId = createRecordIdProvider(() => createSecureUuid(null))
  await assert.rejects(async () => ctx.store.createBooking(booking, getId()), SecureIdError)
  assert.equal(ctx.config.storage.getItem(ctx.store.key), before)
})
test('booking, payment and invoice forms render with crypto unavailable, because IDs are generated on submit only', async () => {
  const { BookingForm } = await loadTsx(new URL('../src/features/sales/workspace/BookingForm.tsx', import.meta.url))
  const { PaymentForm } = await loadTsx(new URL('../src/features/sales/workspace/PaymentForm.tsx', import.meta.url))
  const { InvoiceForm } = await loadTsx(new URL('../src/features/finance/invoices/InvoiceForms.tsx', import.meta.url))
  const ctx = workflow()
  await ctx.store.createBooking(booking, 'legacy-booking')
  const auth = { me: async () => identity('ceo'), login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }) }
  const session = createDjangoSession(auth, { request: async () => assert.fail('render must not send a request') })
  await session.signIn({ email: 'fixture@example.test', password: 'synthetic' })
  await without(globalThis, 'crypto', async () => {
    for (const [Form, props, title] of [[BookingForm, {}, 'Save booking'], [PaymentForm, { bookingId: 'legacy-booking' }, 'Save payment'], [InvoiceForm, {}, 'Save draft']]) {
      const html = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(SessionContext.Provider, { value: session }, createElement(DemoSalesContext.Provider, { value: ctx.store }, createElement(Form, { ...props, onSaved() {}, onCancel() {} })))))
      assert.match(html, new RegExp(title))
    }
  })
})

test('API cancellation works when AbortSignal.throwIfAborted is absent', async () => {
  await without(AbortSignal.prototype, 'throwIfAborted', async () => {
    const client = createApiClient({ baseUrl: 'https://fixture.invalid', fetchImpl: async () => Response.json({ ok: true }) })
    assert.deepEqual(await client.request({ path: '/api/v1/customers/', method: 'GET' }, (value) => value), { ok: true })
    const controller = new AbortController(); controller.abort()
    await assert.rejects(client.request({ path: '/api/v1/customers/', method: 'GET' }, (value) => value, { signal: controller.signal }), { name: 'AbortError' })
    assert.throws(() => throwIfAborted({ aborted: true }), { name: 'AbortError' })
  })
})
test('manual combined abort signals preserve caller/session cancellation and remove listeners', async () => {
  await without(AbortSignal, 'any', async () => {
    for (const cancelIndex of [0, 1]) {
      const controllers = [new AbortController(), new AbortController()]
      let removals = 0
      for (const { signal } of controllers) { const remove = signal.removeEventListener.bind(signal); signal.removeEventListener = (...args) => { removals++; return remove(...args) } }
      const joined = combineAbortSignals(controllers.map((item) => item.signal))
      controllers[cancelIndex].abort('test cancellation')
      assert.equal(joined.signal.aborted, true)
      assert.equal(joined.signal.reason, 'test cancellation')
      assert.equal(removals, 2)
      joined.dispose()
    }
    const already = new AbortController(); already.abort()
    assert.equal(combineAbortSignals([already.signal, new AbortController().signal]).signal.aborted, true)
    const pending = combineAbortSignals([new AbortController().signal, new AbortController().signal]); pending.dispose(); assert.equal(pending.signal.aborted, false)
  })
})
test('live session requests remain cancellable by sign-out without AbortSignal.any', async () => {
  await without(AbortSignal, 'any', async () => {
    const auth = { me: async () => identity('ceo'), login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }) }
    let started
    const ready = new Promise((resolve) => { started = resolve })
    const transport = { request: async (_request, _decode, { signal }) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); started() }) }
    const session = createDjangoSession(auth, transport)
    await session.signIn({ email: 'fixture@example.test', password: 'synthetic' })
    const request = session.client.request({ path: '/api/v1/customers/', method: 'GET' }, (value) => value, { signal: new AbortController().signal })
    const rejected = assert.rejects(request, { name: 'AbortError' })
    await ready; session.signOut(); await rejected
  })
})
test('plain JSON snapshot copying remains detached when structuredClone is absent', async () => {
  await without(globalThis, 'structuredClone', async () => {
    const original = { notes: 'Fictional', decision: { reason: 'Example' }, ids: [uuid], missing: null }
    const copy = copyJsonValue(original); copy.decision.reason = 'Changed'; copy.ids.push('other')
    assert.equal(original.decision.reason, 'Example'); assert.equal(original.ids.length, 1)
    const ctx = workflow()
    await ctx.store.createBooking(booking, 'legacy-booking')
    await ctx.store.recordPayment({ bookingId: 'legacy-booking', amount: '200', method: 'cash', date: '2026-11-01', reference: '', notes: '' }, 'payment')
    await ctx.store.submitToAccounts('legacy-booking')
    ctx.setActor(identity('accounts'))
    await ctx.store.decidePayment('payment', { outcome: 'verified', reason: '' })
    let invoice = await ctx.store.createInvoice({ bookingId: 'legacy-booking', date: '2026-11-01', dueDate: '2026-11-05', notes: '' }, 'invoice')
    invoice = await ctx.store.transitionInvoice(invoice.id, 'prepared', '', 1)
    ctx.setActor(identity('ceo'))
    await ctx.store.transitionInvoice(invoice.id, 'issued', '', 2)
    const before = ctx.config.storage.getItem(ctx.store.key)
    const restored = createDemoSalesStore(ctx.config)
    const result = selectCeoPerformance(restored.getSnapshot().data, identity('ceo'), { from: null, to: null }, '2026-11-13')
    assert.equal(result.receivables.outstandingPaise, 80000)
    assert.equal(result.collectedPaise, 20000)
    assert.equal(ctx.config.storage.getItem(ctx.store.key), before)
  })
})
test('missing browser locks use the existing local queue fallback; denied locks do not execute writes', async () => {
  let calls = 0
  assert.equal(await runBrowserExclusive('fixture', () => ++calls, null), 1)
  assert.equal(await runBrowserExclusive('fixture', () => ++calls, {}), 2)
  await assert.rejects(runBrowserExclusive('fixture', () => ++calls, { request: () => Promise.reject(new Error('denied')) }), /denied/)
  assert.equal(calls, 2)
})
test('error boundary recovery renders safe navigation without exposing raw exception details', async () => {
  const { ScreenErrorBoundary } = await loadTsx(new URL('../src/components/ScreenErrorBoundary.tsx', import.meta.url))
  const boundary = new ScreenErrorBoundary({ children: createElement('p', {}, 'workspace'), recoveryHref: '/connect/login', resetKey: '/live/sales' })
  const failed = ScreenErrorBoundary.getDerivedStateFromError(new Error('private password diagnostic'))
  boundary.state = { ...boundary.state, ...failed }
  const html = renderToStaticMarkup(boundary.render())
  assert.match(html, /This screen couldn/)
  assert.match(html, /Try this screen again/)
  assert.match(html, /href="\/connect\/login"/)
  assert.doesNotMatch(html, /private password diagnostic|stack trace/)
  const reset = ScreenErrorBoundary.getDerivedStateFromProps({ resetKey: '/live/finance' }, boundary.state)
  assert.equal(reset.failed, false)
  assert.equal(reset.attempt, 1)
  assert.deepEqual(ScreenErrorBoundary.getDerivedStateFromProps({ resetKey: '/live/sales' }, { failed: false, attempt: 0, resetKey: '/live/crm' }), { resetKey: '/live/sales' })
})
