import assert from 'node:assert/strict'
import test from 'node:test'
import { demoWorkspace } from '../src/config/workspace.ts'
import { calculateTotals, sortVerticals } from '../src/features/dashboard/model.ts'
import { mockDashboardService } from '../src/features/dashboard/services/mockDashboardService.ts'
import { formatCurrency, formatPercent } from '../src/lib/format.ts'

test('the demo reproduces the Streamlit sample and weighted overall margin', async () => {
  const result = await mockDashboardService.load(demoWorkspace.scope)
  assert.equal(result.verticals.length, 5)
  assert.deepEqual(result.totals, {
    sales: 14919685,
    profit: 1435008.76,
    transactions: 854,
    marginPercent: 1435008.76 / 14919685 * 100,
  })
  assert.equal(formatPercent(result.totals.marginPercent), '9.6%')
  assert.equal(result.source.validation, 'illustrative')
  assert.equal(result.period.label, 'Sample snapshot')
  assert.deepEqual(result.insights.map((insight) => insight.id), ['sales', 'profit', 'margin'])
  assert.match(result.insights[0].body, /Ticketing/)
})

test('filtering applies to KPIs and results while preserving all filter options', async () => {
  const result = await mockDashboardService.load({ ...demoWorkspace.scope, verticalId: 'visa' })
  assert.equal(result.selectedVerticalId, 'visa')
  assert.equal(result.verticals.length, 1)
  assert.equal(result.verticalOptions.length, 5)
  assert.equal(result.totals.sales, 1327991)
  assert.equal(result.totals.profit, 300386.22)
  assert.equal(result.totals.transactions, 140)
})

test('empty or incomplete coverage never becomes a zero total or zero margin', () => {
  assert.deepEqual(calculateTotals([]), { sales: null, profit: null, transactions: null, marginPercent: null })
  const row = { id: 'missing', name: 'Missing', sales: 0, profit: 10, transactions: null, reportedMarginPercent: null }
  assert.deepEqual(calculateTotals([row]), { sales: 0, profit: 10, transactions: null, marginPercent: null })
  assert.equal(calculateTotals([row, { ...row, sales: null }]).sales, null)
  assert.equal(formatCurrency(null), '—')
})

test('money totals retain paise and negative adjustments', () => {
  const row = { id: 'adjustment', name: 'Adjustment', sales: 0.1, profit: 0.1, transactions: 1, reportedMarginPercent: null }
  assert.equal(calculateTotals([row, { ...row, sales: 0.2, profit: -0.2 }]).sales, 0.3)
  assert.equal(calculateTotals([row, { ...row, sales: 0.2, profit: -0.2 }]).profit, -0.1)
})

test('numeric sorting is correct, missing values stay last, and source rows are not mutated', async () => {
  const { verticals } = await mockDashboardService.load(demoWorkspace.scope)
  const rows = [...verticals, { ...verticals[0], id: 'missing', profit: null }]
  const originalIds = rows.map((row) => row.id)
  assert.equal(sortVerticals(rows, { key: 'profit', direction: 'descending' })[0].id, 'ticketing')
  assert.equal(sortVerticals(rows, { key: 'profit', direction: 'ascending' })[0].id, 'other-income')
  for (const direction of ['ascending', 'descending']) {
    assert.equal(sortVerticals(rows, { key: 'profit', direction }).at(-1).id, 'missing')
  }
  assert.deepEqual(rows.map((row) => row.id), originalIds)
})

test('the mock rejects unknown scope, unknown verticals, and cancelled requests', async () => {
  await assert.rejects(mockDashboardService.load({ ...demoWorkspace.scope, companyId: 'other-company' }))
  await assert.rejects(mockDashboardService.load({ ...demoWorkspace.scope, workspaceId: 'other-workspace' }))
  await assert.rejects(mockDashboardService.load({ ...demoWorkspace.scope, verticalId: 'unknown' }))
  const controller = new AbortController()
  const pending = mockDashboardService.load(demoWorkspace.scope, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('mutating a returned result cannot contaminate later requests', async () => {
  const first = await mockDashboardService.load(demoWorkspace.scope)
  first.verticals[0].sales = 0
  const second = await mockDashboardService.load(demoWorkspace.scope)
  assert.equal(second.verticals[0].sales, 11149233)
})
