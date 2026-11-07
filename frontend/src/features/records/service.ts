import type { ApiClient, ServiceRequestOptions } from '../../lib/api/client.ts'
import { ApiError } from '../../lib/api/errors.ts'
import { decodeDjangoPage, isRecord, isText, unwrapDjango } from '../../lib/api/django.ts'

export type ResourceKind = 'customers' | 'leads'
export type Customer = {
  id: string; name: string; email: string; phone: string; company_name: string; gst_number: string
  address: string; notes: string; created_at: string; updated_at: string
}
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'won' | 'lost'
export type Lead = {
  id: string; name: string; email: string; phone: string; source: string; status: LeadStatus
  estimated_value: string; assigned_to: string | null; customer: string | null; created_at: string; updated_at: string
}
export type BusinessRecord = Customer | Lead
export const leadStatuses: LeadStatus[] = ['new', 'contacted', 'qualified', 'won', 'lost']
const customerFields = ['name', 'email', 'phone', 'company_name', 'gst_number', 'address', 'notes'] as const
const leadFields = ['name', 'email', 'phone', 'source', 'status', 'estimated_value'] as const
export function decodeRecord(kind: ResourceKind, payload: unknown): BusinessRecord {
  const fields = kind === 'customers' ? customerFields : leadFields
  if (!isRecord(payload) || !isText(payload.id) || !isText(payload.created_at) || !isText(payload.updated_at)
    || !fields.every((field) => typeof payload[field] === 'string')) throw new ApiError('invalid-response', 'Invalid business record.')
  if (kind === 'leads' && (!leadStatuses.includes(payload.status as LeadStatus)
    || !/^-?\d+(\.\d+)?$/.test(String(payload.estimated_value))
    || !(payload.assigned_to === null || isText(payload.assigned_to))
    || !(payload.customer === null || isText(payload.customer)))) throw new ApiError('invalid-response', 'Invalid lead.')
  // The JSON fields have been checked above. Preserve decimal strings and nullable relations.
  return payload as BusinessRecord
}
export function createRecordsService(client: ApiClient, kind: ResourceKind) {
  const path = '/api/v1/' + kind + '/'
  const decode = (value: unknown) => decodeRecord(kind, value)
  function body(input: Record<string, string>) {
    const fields = kind === 'customers' ? customerFields : leadFields
    return Object.fromEntries(fields.filter((field) => field in input).map((field) => [field, input[field]]))
  }
  return {
    list(page: number, status: string, options?: ServiceRequestOptions) {
      return client.request({ path, method: 'GET', query: { page, page_size: 20, status: kind === 'leads' ? status || undefined : undefined } },
        (payload) => decodeDjangoPage(payload, decode), options)
    },
    create(input: Record<string, string>, options?: ServiceRequestOptions) {
      return client.request({ path, method: 'POST', json: body(input) }, (payload) => decode(unwrapDjango(payload)), options)
    },
    update(id: string, input: Record<string, string>, options?: ServiceRequestOptions) {
      return client.request({ path: path + encodeURIComponent(id) + '/', method: 'PATCH', json: body(input) },
        (payload) => decode(unwrapDjango(payload)), options)
    },
  }
}
