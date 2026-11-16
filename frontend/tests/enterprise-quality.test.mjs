import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { runBrowserExclusive } from '../src/lib/browser/data.ts'
import { createDemoSalesStore } from '../src/features/sales/workflow/store.ts'
import { readCatalog } from '../src/features/sales/prospects/services.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

const prospectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const customerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const identity = { role: 'sales', user: { id: 'sales', full_name: 'Fictional Sales', email: 'sales@example.test' }, organization: { id: 'test-org', name: 'Test' }, permissions: ['leads:*', 'customers:read', 'deals:*'] }

test('exclusive callbacks return promises and release their lock after synchronous validation failures', async () => {
  let locked = false
  const locks = { async request(_key, callback) {
    assert.equal(locked, false, 'a prior validation error must not strand the lock')
    locked = true
    const result = callback()
    assert.equal(typeof result?.then, 'function')
    try { return await result } finally { locked = false }
  } }
  await assert.rejects(runBrowserExclusive('quality', () => { throw new Error('Expected validation failure') }, locks), /Expected validation/)
  assert.equal(await runBrowserExclusive('quality', () => 'recovered', locks), 'recovered')
  await assert.rejects(runBrowserExclusive('quality', async () => { throw new Error('Async failure') }, locks), /Async failure/)
  assert.equal(locked, false)
})

test('financial writes recover after rejected validation through available native Web Locks', { skip: !globalThis.navigator?.locks, timeout: 5000 }, async () => {
  const saved = new Map()
  const store = createDemoSalesStore({ organizationId: identity.organization.id, getIdentity: () => identity,
    storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
    exclusive: (operation) => runBrowserExclusive('enterprise-quality-native', operation),
  })
  const values = { customer: 'Fictional', title: 'Service', amount: '1000', date: '2026-11-01', notes: '' }
  await assert.rejects(store.createBooking({ ...values, amount: '0' }, 'invalid'), /positive/)
  assert.equal((await store.createBooking(values, 'valid')).id, 'valid')
  assert.equal(store.getSnapshot().data.bookings.length, 1)
})

test('repeated customer linking preserves the established booking snapshot and all payment relationships', async () => {
  const saved = new Map()
  const store = createDemoSalesStore({ organizationId: identity.organization.id, getIdentity: () => identity,
    storage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
    now: () => new Date('2026-11-15T12:00:00Z'),
  })
  await store.createBooking({ customer: 'Original prospect', prospectId, confirmed: true, title: 'Service', amount: '1000', date: '2026-11-01', notes: 'Preserve note' }, 'booking')
  await store.linkBookingCustomer('booking', prospectId, customerId, 'Confirmed customer')
  await store.recordPayment({ bookingId: 'booking', amount: '100', method: 'cash', date: '2026-11-01', reference: '', notes: '' }, 'receipt')
  const before = saved.get(store.key)
  await store.linkBookingCustomer('booking', prospectId, customerId, 'Later live name')
  assert.equal(saved.get(store.key), before)
  assert.equal(store.getSnapshot().data.bookings[0].customer, 'Confirmed customer')
  assert.equal(store.getSnapshot().data.payments[0].bookingId, 'booking')
})

test('disabled password inputs disable visibility actions and preserve accessible error associations', async () => {
  const { PasswordField } = await loadTsx(new URL('../src/components/forms/FormField.tsx', import.meta.url))
  const html = renderToStaticMarkup(createElement(PasswordField, { id: 'password', label: 'Password', name: 'password', disabled: true, error: 'Check this field' }))
  assert.match(html, /<button[^>]*disabled=""/)
  assert.match(html, /aria-describedby="password-error"/)
  assert.match(html, /aria-controls="password"/)
  assert.match(html, /aria-invalid="true"/)
})

test('catalog limits expose relationship-filtering recovery instead of an empty history', async () => {
  const client = { request: async (_request, decode) => decode({ success: true, data: { count: 1001, next: null, previous: null, results: [] } }) }
  await assert.rejects(readCatalog(client, 'leads'), /server-side search\/relationship filtering/)
})
