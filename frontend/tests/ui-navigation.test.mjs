import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { liveNavigation, canAccessModule } from '../src/features/auth/live/moduleAccess.ts'
import { liveDestination, liveHome } from '../src/features/auth/live/navigation.ts'
import { navigationContext } from '../src/layouts/navigationContext.ts'
import { createDjangoSession } from '../src/features/auth/live/session.ts'
import { SessionContext } from '../src/features/auth/live/context.ts'
import { DemoSalesContext } from '../src/features/sales/workflow/context.ts'
import { createDemoSalesStore } from '../src/features/sales/workflow/store.ts'
import { createJourneyStore } from '../src/features/sales/prospects/journey.ts'
import { JourneyContext } from '../src/features/sales/prospects/context.ts'
import { loadTsx } from './helpers/load-tsx.mjs'

const permissions = { ceo: ['*:*'], sales: ['customers:read', 'customers:create', 'customers:update', 'leads:*', 'deals:*'], accounts: ['customers:read', 'payments:*', 'invoices:*', 'approvals:approve'], operations: ['customers:read', 'orders:*', 'bookings:*'], admin: ['customers:*', 'leads:*', 'settings:*', 'users:*'] }
const identity = (role = 'sales', changes = {}) => ({ role, user: { id: role + '-user', full_name: 'Fictional ' + role, email: role + '@example.test' }, organization: { id: 'org-a', name: 'Fictional organization' }, permissions: permissions[role], ...changes })
const customerId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const customer = { id: customerId, name: 'Fictional customer', email: '', phone: '', company_name: '', gst_number: '', address: '', notes: '', created_at: '2026-11-01T12:00:00Z', updated_at: '2026-11-01T12:00:00Z' }
const ui = (name) => loadTsx(new URL('../src/' + name, import.meta.url))
async function context(role = 'sales') {
  let actor = identity(role)
  const saved = new Map(), storage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) }
  const client = { request: async () => { throw new Error('SSR must not request an API') } }
  const session = createDjangoSession({ login: async () => ({ requires_org_selection: false, tokens: { access: 'fixture', refresh: 'fixture' } }), me: async () => actor }, client)
  await session.signIn({ email: actor.user.email, password: 'synthetic' })
  const store = createDemoSalesStore({ organizationId: actor.organization.id, storage, getIdentity: () => actor, now: () => new Date('2026-11-15T12:00:00Z') })
  const journey = createJourneyStore({ organizationId: actor.organization.id, storage, getIdentity: () => actor })
  return { session, store, journey, saved, setActor: (value) => { actor = value } }
}
function render(ctx, element, path = '/live/sales') {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(SessionContext.Provider, { value: ctx.session }, createElement(DemoSalesContext.Provider, { value: ctx.store }, createElement(JourneyContext.Provider, { value: ctx.journey }, element)))))
}

test('central navigation advertises Dashboard only for CEO and retains every supported role home', () => {
  for (const [role, home] of Object.entries({ ceo: '/live/dashboard', sales: '/live/sales', accounts: '/live/finance', operations: '/live/operations', admin: '/live/settings' })) {
    assert.equal(liveHome(identity(role)), home)
    assert.equal(canAccessModule(identity(role), '/dashboard'), role === 'ceo')
    assert.equal(liveNavigation(identity(role)).some((item) => item.path === '/dashboard'), role === 'ceo')
    for (const item of liveNavigation(identity(role))) assert.equal(canAccessModule(identity(role), item.path), true)
  }
  assert.deepEqual(liveNavigation(identity('ceo')).map((item) => item.path), ['/dashboard', '/crm', '/sales', '/finance', '/operations', '/settings'])
})

test('unsupported direct dashboard and post-login destinations resolve to role homes without loops', () => {
  for (const role of ['sales', 'accounts', 'operations', 'admin']) assert.equal(liveDestination(identity(role), '/live/dashboard?from=old-link'), liveHome(identity(role)))
  assert.equal(liveDestination(identity('ceo'), '/live/dashboard?period=all'), '/live/dashboard?period=all')
  const restricted = identity('accounts', { permissions: [] })
  assert.equal(liveHome(restricted), '/live/access')
  assert.equal(liveDestination(restricted, '/live/dashboard'), '/live/access')
  assert.equal(liveDestination(restricted, '/live/access'), '/live/access')
  assert.equal(liveDestination(identity('sales'), '/live/access'), '/live/sales')
})

test('expanded and collapsed navigation remove non-CEO Dashboard links and retain accessible names', async () => {
  const { ModuleNav } = await ui('layouts/ModuleNav.tsx')
  for (const role of ['sales', 'accounts', 'operations', 'admin', 'ceo']) {
    const ctx = await context(role)
    for (const collapsed of [false, true]) {
      const html = render(ctx, createElement(ModuleNav, { collapsed }), liveHome(identity(role)))
      assert.equal(html.includes('href="/live/dashboard"'), role === 'ceo')
      if (collapsed) assert.match(html, /aria-label="(Sales|Accounts|Operations|Administration|Dashboard)"/)
      assert.doesNotMatch(html, /href="\/live\/(analytics|reports|automation)"/)
    }
  }
})

test('navigation changes when fresh backend identity permissions and role are accepted', async () => {
  const ctx = await context('ceo')
  assert.ok(liveNavigation(ctx.session.getSnapshot().identity).some((item) => item.path === '/dashboard'))
  ctx.setActor({ ...identity('accounts'), user: ctx.session.getSnapshot().identity.user })
  await ctx.session.refreshIdentity()
  assert.equal(liveNavigation(ctx.session.getSnapshot().identity).some((item) => item.path === '/dashboard'), false)
  assert.equal(liveHome(ctx.session.getSnapshot().identity), '/live/finance')
  ctx.session.signOut()
  assert.equal(ctx.session.getSnapshot().identity, null)
})

test('guarded role views deny unauthorized workspace records and provide a safe home link', async () => {
  const { RequireModuleAccess } = await ui('features/auth/live/RequireModuleAccess.tsx')
  const ctx = await context('sales')
  const html = render(ctx, createElement(RequireModuleAccess, { module: '/finance' }, createElement('p', {}, 'restricted-financial-record')))
  assert.match(html, /Access restricted/); assert.match(html, /href="\/live\/sales"/)
  assert.doesNotMatch(html, /restricted-financial-record/)
})

test('non-CEO dashboard gateway renders no executive records; empty capabilities receive an access state', async () => {
  const { LiveWorkspacePage } = await ui('features/auth/live/LiveWorkspacePage.tsx')
  assert.equal(render(await context('sales'), createElement(LiveWorkspacePage), '/live/dashboard'), '')
  const ctx = await context('accounts'), current = ctx.session.getSnapshot().identity
  ctx.setActor({ ...current, permissions: [] }); await ctx.session.refreshIdentity()
  const { LiveAccessPage } = await ui('features/auth/live/LiveAccessPage.tsx')
  const html = render(ctx, createElement(LiveAccessPage), '/live/access')
  assert.match(html, /No workspace access assigned/); assert.doesNotMatch(html, /CEO Command Centre/)
})

test('CEO dashboard keeps its existing internal surface/layout and has no operational styling scope', async () => {
  const { LiveCeoDashboard } = await ui('features/dashboard/live/LiveCeoDashboard.tsx')
  const html = render(await context('ceo'), createElement(LiveCeoDashboard), '/live/dashboard')
  assert.match(html, /CEO Command Centre/)
  assert.match(html, /class="w-full max-w-\[1440px\]"/)
  assert.match(html, /min-w-0 rounded-lg border border-line bg-paper/)
  assert.match(html, /live CRM/i)
  assert.doesNotMatch(html, /workspace-page|workspace-section|Booking register/)
})

test('shared surface default keeps its original markup; lighter presentation is opt-in', async () => {
  const { SectionCard } = await ui('components/ui/SectionCard.tsx')
  const normal = renderToStaticMarkup(createElement(SectionCard, { title: 'Original' }, 'Body'))
  const plain = renderToStaticMarkup(createElement(SectionCard, { title: 'Operational', appearance: 'section' }, 'Body'))
  assert.match(normal, /class="min-w-0 rounded-lg border border-line bg-paper"/)
  assert.match(normal, /class="p-5"/); assert.doesNotMatch(normal, /workspace-section/)
  assert.match(plain, /workspace-section/); assert.doesNotMatch(plain, /class="p-5"/)
})

test('workspace links and view switches expose active state without pretending to be keyboard tabs', async () => {
  const { WorkspaceNav } = await ui('components/ui/WorkspaceNav.tsx')
  const ctx = await context()
  const html = render(ctx, createElement(WorkspaceNav, { label: 'Sales sections', items: [{ label: 'Overview', to: '/live/sales', end: true }, { label: 'Prospect Master', to: '/live/sales/prospects' }] }), '/live/sales/prospects/example')
  assert.match(html, /aria-current="page"[^>]*>Prospect Master|>Prospect Master<\/a>/)
  assert.doesNotMatch(html, /role="tab"/)
  const toggle = render(ctx, createElement(WorkspaceNav, { label: 'Views', items: [{ label: 'Balances', active: true, onSelect() {} }] }))
  assert.match(toggle, /type="button" aria-pressed="true"/)
})

test('sidebar markup retains collapse controls, modal semantics and comfortable control targets', async () => {
  const { Sidebar } = await ui('layouts/Sidebar.tsx')
  const ctx = await context()
  for (const collapsed of [true, false]) {
    const html = render(ctx, createElement(Sidebar, { collapsed, isOpen: false, onClose() {}, onToggleCollapse() {} }))
    assert.match(html, collapsed ? /aria-label="Expand sidebar"/ : /aria-label="Collapse sidebar"/)
    assert.match(html, /aria-controls="sidebar"/); assert.match(html, /role="dialog" aria-modal="true"/)
    assert.match(html, /aria-hidden="true"/); assert.match(html, /min-h-11 min-w-11/)
    assert.doesNotMatch(html, /href="\/live\/dashboard"/)
  }
})

test('breadcrumbs describe deep Sales/Accounts pages and retain exact CEO context', () => {
  assert.deepEqual(navigationContext('/live/dashboard'), { title: 'Dashboard', parent: null })
  assert.equal(navigationContext('/live/sales/prospects/p/convert').title, 'Customer conversion')
  assert.equal(navigationContext('/live/sales/bookings/new').title, 'Create booking')
  assert.equal(navigationContext('/live/finance', '?view=invoices').title, 'Invoices')
  assert.equal(navigationContext('/live/finance', '?view=receivables').title, 'Receivables & history')
})

test('booking/payment forms retain IDs, validation associations and organized sections', async () => {
  const ctx = await context()
  const { BookingForm } = await ui('features/sales/workspace/BookingForm.tsx'), { PaymentForm } = await ui('features/sales/workspace/PaymentForm.tsx')
  const booking = render(ctx, createElement(BookingForm, { onSaved() {}, onCancel() {} }))
  for (const name of ['Booking contact', 'Service and booking value', 'Booking notes and confirmation']) assert.ok(booking.includes('aria-label="' + name + '"'))
  for (const name of ['booking-title', 'booking-amount', 'booking-date', 'booking-notes']) assert.ok(booking.includes('id="' + name + '"'))
  const payment = render(ctx, createElement(PaymentForm, { bookingId: '', onSaved() {}, onCancel() {} }))
  assert.match(payment, /aria-label="Receipt information"/)
  for (const label of ['Cash', 'UPI', 'Online', 'Save payment', 'Cancel']) assert.ok(payment.includes(label))
})

test('customer transaction view shows only selected history and preserves booking/payment navigation', async () => {
  const ctx = await context()
  await ctx.store.createBooking({ customer: customer.name, customerId, title: 'Fictional service', amount: '1000', date: '2026-11-01', notes: '' }, 'booking')
  await ctx.store.recordPayment({ bookingId: 'booking', amount: '200', method: 'upi', reference: 'FICTIONAL-UI', date: '2026-11-01', notes: '' }, 'receipt')
  const { CustomerHistory } = await ui('features/sales/prospects/SalesCustomerPage.tsx')
  const html = render(ctx, createElement(CustomerHistory, { customer }), '/live/sales/customers/' + customerId + '?tab=transactions')
  assert.match(html, /FICTIONAL-UI/); assert.match(html, /href="\/live\/sales\/bookings\?booking=booking"/)
  assert.doesNotMatch(html, /Loading customer relationships|Interaction and notes history/)
})

test('Accounts deep-linked payment and invoice details are focused and retain immutable decision data', async () => {
  const ctx = await context('accounts')
  ctx.setActor(identity('sales'))
  await ctx.store.createBooking({ customer: customer.name, customerId, title: 'Fictional service', amount: '1000', date: '2026-11-01', notes: '' }, 'booking')
  await ctx.store.recordPayment({ bookingId: 'booking', amount: '200', method: 'cash', reference: '', date: '2026-11-01', notes: '' }, 'receipt')
  await ctx.store.submitToAccounts('booking'); ctx.setActor(identity('accounts'))
  await ctx.store.decidePayment('receipt', { outcome: 'rejected', reason: 'Fictional mismatch' })
  await ctx.store.createInvoice({ bookingId: 'booking', date: '2026-11-01', dueDate: '2026-11-15', notes: '' }, 'invoice')
  const { AccountsVerificationWorkspace } = await ui('features/finance/AccountsVerificationWorkspace.tsx')
  const html = render(ctx, createElement(AccountsVerificationWorkspace), '/live/finance?view=payments&payment=receipt&status=all')
  assert.match(html, /Back to payment reviews/); assert.match(html, /Fictional mismatch/); assert.doesNotMatch(html, /Search payments/)
  const { InvoicesWorkspace } = await ui('features/finance/invoices/InvoicesWorkspace.tsx')
  const invoice = render(ctx, createElement(InvoicesWorkspace), '/live/finance?view=invoices&invoice=invoice')
  assert.match(invoice, /Back to invoices/); assert.match(invoice, /Invoice audit history/); assert.doesNotMatch(invoice, /Search invoices/)
})

test('legacy and current booking deep links show focused details with permitted related-record links', async () => {
  const ctx = await context()
  await ctx.store.createBooking({ customer: customer.name, customerId, title: 'Legacy linked service', amount: '1000', date: '2026-11-01', notes: 'Preserved note' }, 'booking')
  const { SalesWorkflow } = await ui('features/sales/workspace/SalesWorkflow.tsx')
  for (const path of ['/live/sales?booking=booking', '/live/sales/bookings?booking=booking']) {
    const html = render(ctx, createElement(SalesWorkflow), path)
    assert.match(html, /Back to booking register/); assert.match(html, /Preserved note/)
    assert.match(html, new RegExp('href="/live/sales/customers/' + customerId + '"'))
    assert.doesNotMatch(html, /Search bookings|Organization-scoped demo payments pending Accounts/)
  }
})

test('Prospect Master places its permitted create action in the page header', async () => {
  const ctx = await context()
  const { RecordsPage } = await ui('features/records/RecordsPage.tsx')
  const html = render(ctx, createElement(RecordsPage, { kind: 'leads', customerLinkMode: 'booking' }), '/live/sales/prospects')
  assert.match(html.slice(0, html.indexOf('</header>')), /Add prospect/)
  assert.match(html, /Search this prospect page/); assert.match(html, /Status filter/)
})

test('shell preserves CEO main spacing for canonical and trailing-slash dashboard URLs', async () => {
  const { AppShell } = await ui('layouts/AppShell.tsx')
  const ctx = await context('ceo')
  for (const path of ['/live/dashboard', '/live/dashboard/', '/dashboard']) {
    const html = render(ctx, createElement(AppShell), path)
    assert.match(html, /<main[^>]*class="flex-1 overflow-y-auto px-6 py-8 outline-none"/)
  }
})

test('topbar gives useful Sales context and returns from public demo to the real role home', async () => {
  const { Topbar } = await ui('layouts/Topbar.tsx')
  const ctx = await context()
  const live = render(ctx, createElement(Topbar, { onMenuClick() {} }), '/live/sales/prospects/example')
  assert.match(live, /aria-label="Breadcrumbs"/); assert.match(live, /Prospect details/)
  assert.match(live, /Sign out locally/); assert.doesNotMatch(live, /Notifications \(placeholder\)|User profile \(placeholder\)/)
  const sample = render(ctx, createElement(Topbar, { onMenuClick() {} }), '/dashboard')
  assert.match(sample, /href="\/live\/sales"/); assert.doesNotMatch(sample, /href="\/live\/dashboard"/)
})
