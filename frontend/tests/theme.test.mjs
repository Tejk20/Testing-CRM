import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { createThemeStore, THEME_STORAGE_KEY } from '../src/lib/theme/store.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8')
const css = await read('src/styles/globals.css')
const html = await read('index.html')
const bootstrap = html.match(/<script id="theme-bootstrap">([\s\S]*?)<\/script>/)[1]
function boot({ saved = null, dark = false, brokenStorage = false, brokenMedia = false } = {}) {
  const attributes = {}, requests = []
  runInNewContext(bootstrap, {
    localStorage: { getItem(key) { requests.push(key); if (brokenStorage) throw new Error('Blocked'); return saved } },
    window: { matchMedia() { if (brokenMedia) throw new Error('Unsupported'); return { matches: dark } } },
    document: { documentElement: { setAttribute(key, value) { attributes[key] = value } } },
  })
  assert.deepEqual(requests, [THEME_STORAGE_KEY])
  return attributes['data-theme']
}
function fixture({ saved = null, dark = false, legacy = false } = {}) {
  const rows = new Map([['analytical-crm:demo-sales:v1:org-a', 'unchanged records'], ['sidebar-collapsed', 'true']])
  if (saved !== null) rows.set(THEME_STORAGE_KEY, saved)
  const attributes = {}, writes = [], mediaListeners = new Set(), storageListeners = new Set()
  let blocked = false
  const storage = { getItem: (key) => { if (blocked) throw new Error('Blocked'); return rows.get(key) ?? null }, setItem(key, value) { if (blocked) throw new Error('Quota'); writes.push([key, value]); rows.set(key, value) } }
  const media = { matches: dark }
  if (legacy) { media.addListener = (fn) => mediaListeners.add(fn); media.removeListener = (fn) => mediaListeners.delete(fn) }
  else { media.addEventListener = (_, fn) => mediaListeners.add(fn); media.removeEventListener = (_, fn) => mediaListeners.delete(fn) }
  const environment = { root: { setAttribute: (key, value) => { attributes[key] = value } }, storage, media,
    events: { addEventListener: (_, fn) => storageListeners.add(fn), removeEventListener: (_, fn) => storageListeners.delete(fn) } }
  return { store: createThemeStore(environment), environment, rows, writes, attributes, mediaListeners, storageListeners,
    block: (value) => { blocked = value }, system(value) { media.matches = value; mediaListeners.forEach((fn) => fn()) },
    external(value, key = THEME_STORAGE_KEY, storageArea = storage) { if (value === null) rows.delete(key); else rows.set(key, value); storageListeners.forEach((fn) => fn({ key, newValue: value, storageArea })) } }
}

test('blocking bootstrap restores either saved theme before rendering, ahead of system preference', () => {
  assert.equal(boot({ saved: 'light', dark: true }), 'light')
  assert.equal(boot({ saved: 'dark', dark: false }), 'dark')
  assert.equal(boot({ dark: true }), 'dark'); assert.equal(boot(), 'light')
})

test('bootstrap safely resolves invalid preferences and unavailable storage/media', () => {
  for (const saved of ['', 'Dark', 'system', '{invalid', '<script>']) assert.equal(boot({ saved, dark: true }), 'dark')
  assert.equal(boot({ brokenStorage: true, dark: true }), 'dark')
  assert.equal(boot({ brokenMedia: true, saved: 'dark' }), 'dark')
  assert.equal(boot({ brokenStorage: true, brokenMedia: true }), 'light')
})

test('document bootstrap is classic/blocking and critical backgrounds agree with shared tokens', () => {
  const script = html.match(/<script id="theme-bootstrap"[^>]*>/)?.[0]
  assert.ok(script); assert.doesNotMatch(script, /\bsrc=|defer|async|type="module"/)
  assert.ok(html.indexOf(script) < html.indexOf('src="/src/main.tsx"'))
  const light = css.match(/--color-canvas:\s*(#[\da-f]+);/i)[1]
  const dark = css.match(/:root\[data-theme='dark'\][\s\S]*?--color-canvas:\s*(#[\da-f]+);/i)[1]
  assert.ok(html.includes('background: ' + light)); assert.ok(html.includes('background: ' + dark))
  assert.match(html, /html\[data-theme='dark'\].*color-scheme: dark/)
})

test('runtime and pre-paint resolution agree, including unusable saved values', () => {
  for (const saved of [null, 'light', 'dark', 'broken']) for (const dark of [false, true]) {
    const ctx = fixture({ saved, dark })
    assert.equal(ctx.store.getSnapshot().theme, boot({ saved, dark }))
    assert.equal(ctx.attributes['data-theme'], boot({ saved, dark }))
    assert.equal(ctx.writes.length, 0, 'System/default choices must not become an explicit saved preference')
  }
})

test('system changes apply only when there is no explicit preference', () => {
  const ctx = fixture(), unsubscribe = ctx.store.subscribe(() => {})
  ctx.system(true); assert.equal(ctx.store.getSnapshot().theme, 'dark')
  ctx.store.toggle(); ctx.system(true)
  assert.equal(ctx.store.getSnapshot().theme, 'light')
  assert.equal(ctx.rows.get(THEME_STORAGE_KEY), 'light'); unsubscribe()
})

test('toggle persists only its own preference and restores it in a fresh store', () => {
  const ctx = fixture(), before = new Map(ctx.rows)
  ctx.store.toggle(); assert.equal(ctx.attributes['data-theme'], 'dark')
  assert.deepEqual(ctx.writes, [[THEME_STORAGE_KEY, 'dark']])
  for (const [key, value] of before) assert.equal(ctx.rows.get(key), value)
  const restored = createThemeStore(ctx.environment)
  assert.equal(restored.getSnapshot().theme, 'dark')
  ctx.store.toggle(); assert.equal(ctx.attributes['data-theme'], 'light')
})

test('storage failure still changes this tab, reports failure and prevents system override of an explicit choice', () => {
  const ctx = fixture({ dark: true }), unsubscribe = ctx.store.subscribe(() => {})
  ctx.block(true); ctx.store.toggle()
  assert.deepEqual(ctx.store.getSnapshot(), { theme: 'light', preference: 'light', saveFailed: true })
  ctx.system(true); assert.equal(ctx.attributes['data-theme'], 'light')
  assert.equal(ctx.rows.has(THEME_STORAGE_KEY), false)
  ctx.block(false); ctx.store.toggle(); assert.equal(ctx.store.getSnapshot().saveFailed, false)
  assert.equal(ctx.rows.get(THEME_STORAGE_KEY), 'dark'); unsubscribe()
})

test('unavailable browser capabilities never prevent rendering or a temporary theme choice', () => {
  const ctx = createThemeStore({})
  assert.equal(ctx.getSnapshot().theme, 'light')
  const stop = ctx.subscribe(() => {}); ctx.toggle()
  assert.equal(ctx.getSnapshot().theme, 'dark'); assert.equal(ctx.getSnapshot().saveFailed, true); stop()
  assert.doesNotThrow(() => createThemeStore({ storage: { getItem() { throw new Error('Denied') } } }))
})

test('cross-tab preferences synchronize and unrelated or session-storage events do not change the theme', () => {
  const ctx = fixture(), unsubscribe = ctx.store.subscribe(() => {})
  ctx.external('dark'); assert.equal(ctx.attributes['data-theme'], 'dark')
  ctx.external('light', 'sidebar-collapsed'); assert.equal(ctx.attributes['data-theme'], 'dark')
  ctx.external('light', THEME_STORAGE_KEY, {}); assert.equal(ctx.attributes['data-theme'], 'dark')
  ctx.system(true); ctx.external(null); assert.equal(ctx.store.getSnapshot().preference, null)
  assert.equal(ctx.attributes['data-theme'], 'dark')
  ctx.external('light'); assert.equal(ctx.attributes['data-theme'], 'light'); unsubscribe()
})

test('listeners are shared and cleaned up across unmount/remount, including legacy media queries', () => {
  for (const legacy of [false, true]) {
    const ctx = fixture({ legacy }), stopA = ctx.store.subscribe(() => {}), stopB = ctx.store.subscribe(() => {})
    assert.equal(ctx.mediaListeners.size, 1); assert.equal(ctx.storageListeners.size, 1)
    stopA(); assert.equal(ctx.mediaListeners.size, 1)
    stopB(); assert.equal(ctx.mediaListeners.size, 0); assert.equal(ctx.storageListeners.size, 0)
    const stopC = ctx.store.subscribe(() => {}); ctx.system(true)
    assert.equal(ctx.attributes['data-theme'], 'dark'); stopC()
  }
})

test('unchanged theme snapshots remain stable for React subscribers', () => {
  const ctx = fixture({ saved: 'dark' }); let notifications = 0
  const stop = ctx.store.subscribe(() => { notifications++ }), snapshot = ctx.store.getSnapshot()
  ctx.system(true); ctx.external('dark')
  assert.equal(ctx.store.getSnapshot(), snapshot); assert.equal(notifications, 0)
  ctx.store.toggle(); assert.equal(notifications, 1); stop()
})

const ui = (path) => loadTsx(new URL('../src/' + path, import.meta.url))
test('theme toggle is a labelled native button with pressed state, available in both account headers', async () => {
  const { ThemeToggle } = await ui('components/ThemeToggle.tsx')
  const markup = renderToStaticMarkup(createElement(ThemeToggle))
  assert.match(markup, /type="button"/); assert.match(markup, /aria-label="Dark mode"/)
  assert.match(markup, /aria-pressed="false"/); assert.match(markup, /Switch to dark mode/)
  const { AuthLayout } = await ui('layouts/AuthLayout.tsx')
  for (const live of [false, true]) {
    const view = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(AuthLayout, { live })))
    assert.match(view, /aria-label="Dark mode"/)
  }
})

test('all five role topbars contain the same toggle without granting routes or changing identity', async () => {
  const { Topbar } = await ui('layouts/Topbar.tsx')
  for (const role of ['ceo', 'sales', 'accounts', 'operations', 'admin']) {
    const identity = { role, organization: { id: 'org-a', name: 'Fictional QA' }, user: { id: role, full_name: role, email: role + '@example.test' }, permissions: [] }
    const session = createDjangoSession({ login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }), me: async () => identity }, { request() { throw new Error('No API during theme rendering') } })
    await session.signIn({ email: identity.user.email, password: 'fixture' })
    const before = session.getSnapshot()
    const view = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/live/sales'] }, createElement(SessionContext.Provider, { value: session }, createElement(Topbar, { onMenuClick() {} }))))
    assert.match(view, /aria-label="Dark mode"/); assert.equal(session.getSnapshot(), before)
  }
})

function tokens(block) { return Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*(#[\da-f]{6});/ig)].map(([, name, value]) => [name, value])) }
const lightTokens = tokens(css.match(/@theme\s*\{([^}]+)\}/)[1])
const darkTokens = { ...lightTokens, ...tokens(css.match(/:root\[data-theme='dark'\]\s*\{([^}]+)\}/)[1]) }
function rgb(hex) { return hex.slice(1).match(/../g).map((part) => parseInt(part, 16)) }
function luminance(channels) { return channels.map((value) => { const n = value / 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4 }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0) }
function contrast(a, b) { const values = [luminance(a), luminance(b)].sort((a, b) => b - a); return (values[0] + 0.05) / (values[1] + 0.05) }
const blend = (fg, bg, opacity) => fg.map((value, index) => value * opacity + bg[index] * (1 - opacity))
test('shared text, action, error and focus colors meet contrast targets in both palettes', () => {
  for (const palette of [lightTokens, darkTokens]) for (const surface of ['paper', 'canvas']) {
    const bg = rgb(palette[surface])
    for (const name of ['ink', 'ink-soft', 'muted', 'positive', 'danger']) assert.ok(contrast(rgb(palette[name]), bg) >= 4.5, name + ' on ' + surface)
    for (const name of ['focus', 'control', 'forest']) assert.ok(contrast(rgb(palette[name]), bg) >= 3, name + ' on ' + surface)
    for (const [tone, opacity] of [['danger', 0.05], ['positive', 0.05]]) assert.ok(contrast(rgb(palette[tone]), blend(rgb(palette[tone]), bg, opacity)) >= 4.5, tone + ' notice')
    assert.ok(contrast(rgb(palette['ink-soft']), blend(rgb(palette.gold), bg, 0.1)) >= 4.5, 'Attention notice')
    for (const background of ['forest', 'forest-hover']) assert.ok(contrast(rgb(palette['on-brand']), rgb(palette[background])) >= 4.5, 'Action label')
  }
  assert.equal(darkTokens.accent, lightTokens.accent, 'Snatcho orange is preserved')
})

test('theme changes preserve chart values, scales and markup rather than recomputing business data', async () => {
  const { HorizontalBarChart } = await ui('components/charts/HorizontalBarChart.tsx')
  const ctx = fixture(), props = { label: 'Existing data', data: [{ id: 'a', label: 'Income', value: 100 }, { id: 'b', label: 'Adjustment', value: -50 }], formatValue: String }
  const before = renderToStaticMarkup(createElement(HorizontalBarChart, props)); ctx.store.toggle()
  const after = renderToStaticMarkup(createElement(HorizontalBarChart, props))
  assert.equal(before, after); assert.match(after, /Income/); assert.match(after, /Adjustment/)
  assert.match(after, /text-ink-soft/); assert.match(after, /text-ink tabular-nums/)
})
