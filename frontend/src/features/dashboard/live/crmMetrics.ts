import type { ApiClient, ServiceRequestOptions } from '../../../lib/api/client.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import { djangoErrorMessage } from '../../../lib/api/django.ts'
import type { Identity } from '../../auth/live/types.ts'
import { hasPermission } from '../../auth/live/session.ts'
import { createRecordsService, leadStatuses, type LeadStatus } from '../../records/service.ts'

export type CrmMetric<T> = { state: 'ready'; value: T } | { state: 'restricted' | 'error'; value: null; message: string }
export type CeoCrmMetrics = {
  organizationId: string
  userId: string
  loadedAt: string
  customers: CrmMetric<number>
  leads: CrmMetric<number>
  pipeline: CrmMetric<Record<LeadStatus, number>>
}

/** Count metadata from confirmed list/status contracts, never an aggregate endpoint or page-row estimate. */
export function createCeoCrmService(client: ApiClient) {
  const customers = createRecordsService(client, 'customers')
  const leads = createRecordsService(client, 'leads')
  return {
    async load(identity: Identity, options: ServiceRequestOptions = {}): Promise<CeoCrmMetrics> {
      async function read<T>(resource: string, operation: () => Promise<T>): Promise<CrmMetric<T>> {
        throwIfAborted(options.signal)
        if (identity.role !== 'ceo' || !hasPermission(identity, resource, 'read')) return { state: 'restricted', value: null, message: 'Current CEO and ' + (resource === 'leads' ? 'prospect' : resource) + '-read access is required.' }
        try { const value = await operation(); throwIfAborted(options.signal); return { state: 'ready', value } }
        catch (cause) { throwIfAborted(options.signal); return { state: 'error', value: null, message: djangoErrorMessage(cause) } }
      }
      const [customerCount, leadCount, pipeline] = await Promise.all([
        read('customers', () => customers.count('', options)),
        read('leads', () => leads.count('', options)),
        read('leads', async () => {
          const counts = await Promise.all(leadStatuses.map(async (status) => [status, await leads.count(status, options)] as const))
          return Object.fromEntries(counts) as Record<LeadStatus, number>
        }),
      ])
      return { organizationId: identity.organization.id, userId: identity.user.id, loadedAt: new Date().toISOString(), customers: customerCount, leads: leadCount, pipeline }
    },
  }
}
export function consistentPipeline(data: CeoCrmMetrics): boolean {
  if (data.leads.state !== 'ready' || data.pipeline.state !== 'ready') return false
  const counts = data.pipeline.value
  const sum = leadStatuses.reduce((total, status) => total + counts[status], 0)
  return Number.isSafeInteger(sum) && sum === data.leads.value
}
export const leadStatusDrilldown = (status: LeadStatus) => '/live/sales/leads?' + new URLSearchParams({ status })
