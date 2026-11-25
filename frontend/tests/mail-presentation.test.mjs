import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { loadTsx } from './helpers/load-tsx.mjs'

const view = await loadTsx(new URL('../src/features/automation/MailSendFeedback.tsx', import.meta.url))
const sent = { id: 'synthetic', state: 'sent', recipient: 'recipient@example.test', message_id: 'abc123', error_code: null }

test('successful send feedback names the actual recipient and hides technical IDs', () => {
  const html = renderToStaticMarkup(createElement(view.MailSendFeedback, { result: sent, recipient: 'other@example.test' }))
  assert.match(html, /Email successfully sent/)
  assert.match(html, /To: recipient@example.test/)
  assert.match(html, /role="status"/)
  assert.doesNotMatch(html, /abc123|other@example.test/)
})

test('pending, failed, uncertain or invalid acknowledgements cannot display success', () => {
  for (const result of [null, { ...sent, state: 'uncertain' }, { ...sent, state: 'processing' }, { ...sent, state: 'failed' }, { ...sent, message_id: null }]) {
    assert.equal(renderToStaticMarkup(createElement(view.MailSendFeedback, { result, recipient: 'recipient@example.test' })), '')
  }
})

test('minimized send history omits private recipient rows from the rendered output', () => {
  const html = renderToStaticMarkup(createElement(view.MailSendHistory, { items: [sent], expanded: false, onToggle() {}, onReconcile() {}, busy: false, connected: true }))
  assert.match(html, /Show send history \(1\)/)
  assert.match(html, /aria-expanded="false"/)
  assert.doesNotMatch(html, /recipient@example.test|abc123/)
})

test('expanded history shows recipients instead of Gmail IDs and retains safe reconciliation', () => {
  const html = renderToStaticMarkup(createElement(view.MailSendHistory, { items: [sent, { ...sent, id: 'uncertain', state: 'uncertain', recipient: null }], expanded: true, onToggle() {}, onReconcile() {}, busy: false, connected: true }))
  assert.match(html, /Hide send history/)
  assert.match(html, /aria-expanded="true"/)
  assert.match(html, /To: recipient@example.test/)
  assert.match(html, /Recipient unavailable/)
  assert.match(html, /Check Gmail without resending/)
  assert.doesNotMatch(html, /abc123|Gmail ID/)
})
