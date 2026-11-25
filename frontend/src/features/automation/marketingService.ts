import type { ApiClient } from '../../lib/api/client.ts'
import { objectResponse } from './service.ts'

export type MarketingConfiguration = { website_url: string; ga4_property_id: string; search_console_property: string; version: number }
export type Audit = { id: string; source: string; created_at: string; mode: string; urls_scanned: number; ignored_external_urls: number; counts: Record<string, number>; findings: { url: string; issue: string; status_code: number }[]; findings_truncated: boolean; missing_check_columns: string[] }
export type MarketingOverview = { mode: string; can_manage: boolean; configuration: MarketingConfiguration; connections: { provider: string; state: string; verified: boolean }[]; latest_audit: Audit | null; events: { name: string; purpose: string; properties: string[] }[]; rules: { key: string; label: string; source: string; condition: string; department: string; state: string }[]; limitations: string[]; live_rules_enabled: boolean }
export type DemoReport = { mode: string; source: string; message: string; totals: Record<string, number>; daily: { date: string; active_users: number; sessions: number; enquiries: number; organic_clicks: number; impressions: number }[] }
export type RulePreview = { mode: string; tasks_created: number; notifications_sent: number; emails_sent: number; evaluations: { rule: string; source: string; matched: boolean | null; action: string; current?: number; baseline?: number; count?: number }[] }

export function createMarketingService(client: ApiClient) {
  const base = '/api/v1/integrations/automation/marketing/'
  return {
    overview: (signal?: AbortSignal) => client.request({ path: base, method: 'GET' }, objectResponse<MarketingOverview>, { signal }),
    configure: (configuration: MarketingConfiguration) => client.request({ path: base + 'configuration/', method: 'POST', json: configuration }, objectResponse<{ configuration: MarketingConfiguration; connected: false; message: string }>),
    demo: (start: string, end: string) => client.request({ path: base + 'demo-report/', method: 'GET', query: { start: start || undefined, end: end || undefined } }, objectResponse<DemoReport>),
    importAudit: (file: File) => { const formData = new FormData(); formData.append('file', file); return client.request({ path: base + 'audits/', method: 'POST', formData }, objectResponse<{ audit: Audit; duplicate: boolean }>) },
    validateEvent: (event_name: string, properties: Record<string, string>) => client.request({ path: base + 'events/validate/', method: 'POST', json: { event_name, properties } }, objectResponse<{ valid: boolean; mode: string; sent: false; stored: false; message: string }>),
    preview: () => client.request({ path: base + 'rules/preview/', method: 'GET' }, objectResponse<RulePreview>),
  }
}
