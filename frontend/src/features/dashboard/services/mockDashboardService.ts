import { demoWorkspace } from '../../../config/workspace.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import { buildInsights, calculateTotals } from '../model.ts'
import type { CeoDashboardService, VerticalPerformance } from '../types.ts'

// Exact illustrative values from app.py:548–555. They are not verified customer results.
const sampleVerticals: readonly VerticalPerformance[] = [
  { id: 'ticketing', name: 'Ticketing', transactions: 625, sales: 11149233, profit: 766507.41, reportedMarginPercent: 6.9 },
  { id: 'holidays', name: 'Holidays', transactions: 62, sales: 2370614, profit: 308593.16, reportedMarginPercent: 13.0 },
  { id: 'visa', name: 'Visa', transactions: 140, sales: 1327991, profit: 300386.22, reportedMarginPercent: 22.6 },
  { id: 'other-income', name: 'Other Income', transactions: 19, sales: 16564, profit: 12671.97, reportedMarginPercent: 76.5 },
  { id: 'service-charge', name: 'Service Charge', transactions: 8, sales: 55283, profit: 46850.00, reportedMarginPercent: 84.7 },
]

export const mockDashboardService: CeoDashboardService = {
  async load(query, { signal } = {}) {
    throwIfAborted(signal)
    if (query.workspaceId !== demoWorkspace.scope.workspaceId || query.companyId !== demoWorkspace.scope.companyId) {
      throw new Error('No demo dataset is available for this workspace and company.')
    }
    if (query.verticalId && !sampleVerticals.some((row) => row.id === query.verticalId)) {
      throw new Error('The selected business vertical is unavailable.')
    }
    await Promise.resolve()
    throwIfAborted(signal)

    const verticals = sampleVerticals.filter((row) => !query.verticalId || row.id === query.verticalId).map((row) => ({ ...row }))
    return {
      workspace: { ...demoWorkspace.scope, companyName: demoWorkspace.companyName },
      role: 'ceo',
      currency: 'INR',
      // The original fallback rows have no confirmed accounting period.
      period: { id: 'prototype-sample', label: 'Sample snapshot' },
      source: { kind: 'demo', label: 'SunRaj demo dataset', validation: 'illustrative' },
      selectedVerticalId: query.verticalId ?? null,
      verticalOptions: sampleVerticals.map(({ id, name }) => ({ id, name })),
      verticals,
      totals: calculateTotals(verticals),
      insights: buildInsights(verticals),
      coverage: [
        { id: 'verticals', label: 'Business verticals', detail: 'Illustrative sales, profit and transaction summary.', status: 'available' },
        { id: 'details', label: 'Service & employee performance', detail: 'No service or staff detail is included in this sample.', status: 'not-provided' },
        { id: 'customers', label: 'Customer & new business', detail: 'No customer-category or new-client data is included.', status: 'not-provided' },
        { id: 'validation', label: 'Financial validation & data quality', detail: 'No source workbook or issue register is connected.', status: 'not-run' },
      ],
    }
  },
}
