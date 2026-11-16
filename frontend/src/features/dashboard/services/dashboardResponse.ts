import { ApiError } from '../../../lib/api/errors.ts'
import type { CeoDashboardData, CeoDashboardQuery } from '../types.ts'

type RecordValue = Record<string, unknown>
const record = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const metric = (value: unknown): value is number | null => value === null || (typeof value === 'number' && Number.isFinite(value))
const list = (value: unknown, valid: (item: unknown) => boolean): boolean => Array.isArray(value) && value.every(valid)

function isDashboardData(value: unknown): value is CeoDashboardData {
  if (!record(value) || !record(value.workspace) || !record(value.period) || !record(value.source) || !record(value.totals)) return false
  return text(value.workspace.workspaceId) && text(value.workspace.companyId) && text(value.workspace.companyName)
    && value.role === 'ceo'
    && typeof value.currency === 'string' && /^[A-Z]{3}$/.test(value.currency)
    && text(value.period.id) && text(value.period.label)
    && (value.source.kind === 'demo' || value.source.kind === 'api') && text(value.source.label)
    && typeof value.source.validation === 'string' && ['illustrative', 'unvalidated', 'validated'].includes(value.source.validation)
    && (value.selectedVerticalId === null || text(value.selectedVerticalId))
    && list(value.verticalOptions, (item) => record(item) && text(item.id) && text(item.name))
    && list(value.verticals, (item) => record(item) && text(item.id) && text(item.name)
      && metric(item.transactions) && metric(item.sales) && metric(item.profit) && metric(item.reportedMarginPercent))
    && metric(value.totals.sales) && metric(value.totals.profit) && metric(value.totals.transactions) && metric(value.totals.marginPercent)
    && list(value.insights, (item) => record(item) && text(item.id) && text(item.title) && text(item.body))
    && list(value.coverage, (item) => record(item) && text(item.id) && text(item.label) && text(item.detail)
      && typeof item.status === 'string' && ['available', 'not-provided', 'not-run'].includes(item.status))
}

/** Correlation check only; tenant authorization must be enforced by the backend. */
export function assertDashboardScope(data: CeoDashboardData, query: CeoDashboardQuery): void {
  if (data.workspace.workspaceId !== query.workspaceId || data.workspace.companyId !== query.companyId || data.selectedVerticalId !== (query.verticalId ?? null)) {
    throw new ApiError('invalid-response', 'The dashboard response does not match the requested workspace and filter.')
  }
}

/** Validate the mapped frontend shape. This is not an assumed backend wire format. */
export function decodeDashboardResponse(payload: unknown, query: CeoDashboardQuery): CeoDashboardData {
  if (!isDashboardData(payload)) throw new ApiError('invalid-response', 'The mapped dashboard response is incomplete or invalid.')
  assertDashboardScope(payload, query)
  return payload
}
