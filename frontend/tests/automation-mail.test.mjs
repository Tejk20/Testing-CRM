import assert from 'node:assert/strict'
import test from 'node:test'
import { createAutomationService, deliveryResponse, isOAuthReply, oauthAuthorizationUrl, rejectedBeforeSend } from '../src/features/automation/service.ts'
import { ApiError } from '../src/lib/api/errors.ts'

const uuid = '11111111-1111-4111-8111-111111111111'
const envelope = (data) => ({ success: true, data })

test('only a matching unattempted draft distinguishes local rejection from an uncertain send', () => {
  const rejected = new ApiError('http', 'rejected', { status: 400 })
  const draft = { id: uuid, delivery: null }
  assert.equal(rejectedBeforeSend(rejected, draft, uuid), true)
  assert.equal(rejectedBeforeSend(rejected, { ...draft, id: 'different' }, uuid), false)
  assert.equal(rejectedBeforeSend(rejected, { ...draft, delivery: { state: 'uncertain' } }, uuid), false)
  assert.equal(rejectedBeforeSend(new ApiError('http', 'unknown', { status: 500 }), draft, uuid), false)
  assert.equal(rejectedBeforeSend(new Error('timeout'), draft, uuid), false)
})

test('mail service construction is inert and inbox only reads cached CRM data', async () => {
  const calls = []
  const api = createAutomationService({ request: async (req, decode) => { calls.push(req); return decode(envelope({ items: [], count: 0 })) } })
  assert.equal(calls.length, 0)
  await api.inbox()
  assert.equal(calls[0].method, 'GET')
  assert.equal(calls[0].path, '/api/v1/integrations/automation/mail/messages/')
  assert.equal(calls.length, 1)
})

test('preview cannot send and send supplies one explicit idempotent mutation', async () => {
  const calls = []
  const api = createAutomationService({ request: async (req, decode) => {
    calls.push(req)
    return decode(envelope(req.json.dry_run ? { mode: 'dry_run' } : { id: uuid, state: 'sent', message_id: 'abc123' }))
  } })
  await api.preview(uuid, uuid)
  assert.equal(calls[0].json.dry_run, true)
  assert.equal(calls[0].json.confirm_send, undefined)
  await api.send(uuid, uuid)
  assert.equal(calls[1].method, 'POST')
  assert.deepEqual(calls[1].json, { idempotency_key: uuid, dry_run: false, confirm_send: true })
  assert.equal(calls.length, 2)
})

test('send failure does not cause retries or an automatic second request', async () => {
  let calls = 0
  const api = createAutomationService({ request: async () => { calls++; throw new Error('uncertain') } })
  await assert.rejects(api.send(uuid, uuid))
  assert.equal(calls, 1)
})

test('reconciliation calls only the search endpoint', async () => {
  const calls = []
  const api = createAutomationService({ request: async (req, decode) => { calls.push(req); return decode(envelope({ id: uuid, state: 'uncertain' })) } })
  await api.reconcile(uuid)
  assert.match(calls[0].path, /deliveries\/.+\/reconcile\/$/)
  assert.equal(calls.length, 1)
})

test('sent response requires a real-shaped Gmail message ID', () => {
  assert.throws(() => deliveryResponse(envelope({ id: uuid, state: 'sent', message_id: null })))
  assert.throws(() => deliveryResponse(envelope({ id: uuid, state: 'accepted' })))
  assert.equal(deliveryResponse(envelope({ id: uuid, state: 'uncertain' })).state, 'uncertain')
})

test('OAuth popup replies require exact origin, source and state', () => {
  const popup = {}
  const event = { origin: 'http://localhost:5174', source: popup, data: { type: 'snatcho-mail-oauth', state: 'expected', code: 'synthetic' } }
  assert.equal(isOAuthReply(event, event.origin, popup, 'expected'), true)
  assert.equal(isOAuthReply(event, 'https://attacker.invalid', popup, 'expected'), false)
  assert.equal(isOAuthReply({ ...event, source: {} }, event.origin, popup, 'expected'), false)
  assert.equal(isOAuthReply(event, event.origin, popup, 'different'), false)
  assert.equal(isOAuthReply(event, event.origin, null, 'expected'), false)
})

test('OAuth navigation rejects unknown destinations and mismatched state', () => {
  assert.match(oauthAuthorizationUrl('https://accounts.google.com/o/oauth2/v2/auth?state=good', 'good'), /^https:\/\/accounts.google.com/)
  assert.throws(() => oauthAuthorizationUrl('https://attacker.invalid/?state=good', 'good'))
  assert.throws(() => oauthAuthorizationUrl('https://accounts.google.com/o/oauth2/v2/auth?state=bad', 'good'))
})

test('mailbox IDs cannot inject API paths', () => {
  const api = createAutomationService({ request: async () => { throw new Error('transport must not be reached') } })
  assert.throws(() => api.detail('../another-user'))
})
