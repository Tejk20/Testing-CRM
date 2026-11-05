import type { WorkspaceScope } from '../../config/workspace.ts'
import type { ServiceRequestOptions } from '../../lib/api/client.ts'

/** Provisional frontend contract, not a declaration of existing HTTP endpoints. */
export type CeoDashboardQuery = WorkspaceScope & { readonly verticalId?: string }

export type VerticalPerformance = {
  id: string
  name: string
  transactions: number | null
  sales: number | null
  profit: number | null
  reportedMarginPercent: number | null
}

export type DashboardTotals = {
  sales: number | null
  profit: number | null
  transactions: number | null
  marginPercent: number | null
}

export type DashboardInsight = { id: string; title: string; body: string }

export type CeoDashboardData = {
  workspace: WorkspaceScope & { companyName: string }
  role: 'ceo'
  currency: string
  period: { id: string; label: string }
  source: {
    kind: 'demo' | 'api'
    label: string
    validation: 'illustrative' | 'unvalidated' | 'validated'
  }
  selectedVerticalId: string | null
  verticalOptions: { id: string; name: string }[]
  verticals: VerticalPerformance[]
  totals: DashboardTotals
  insights: DashboardInsight[]
  coverage: {
    id: string
    label: string
    detail: string
    status: 'available' | 'not-provided' | 'not-run'
  }[]
}

export interface CeoDashboardService {
  load(query: CeoDashboardQuery, options?: ServiceRequestOptions): Promise<CeoDashboardData>
}

export type VerticalSortKey = 'name' | 'transactions' | 'sales' | 'profit' | 'reportedMarginPercent'
export type VerticalSort = { key: VerticalSortKey; direction: 'ascending' | 'descending' }
