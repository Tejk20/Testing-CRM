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
export type RecordInput = Record<string, string | null>
type RecordFor<Kind extends ResourceKind> = Kind extends 'customers' ? Customer : Lead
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
    || !(payload.customer === null || isText(payload.customer)))) throw new ApiError('invalid-response', 'Invalid prospect.')
  // The JSON fields have been checked above. Preserve decimal strings and nullable relations.
  return payload as BusinessRecord
}
export function createRecordsService<Kind extends ResourceKind>(client: ApiClient, kind: Kind) {
  const path = '/api/v1/' + kind + '/'
  const decode = (value: unknown) => decodeRecord(kind, value) as RecordFor<Kind>
  function decodeIdentity(payload: unknown, id: string) {
    const record = decode(unwrapDjango(payload))
    const matches = isUuid(id) && isUuid(record.id) ? id.toLowerCase() === record.id.toLowerCase() : id === record.id
    if (!matches) throw new ApiError('invalid-response', 'The response does not match the requested record identity.')
    return record
  }
  function body(input: RecordInput) {
    const fields = kind === 'customers' ? customerFields : [...leadFields, 'customer', 'assigned_to']
    return Object.fromEntries(fields.filter((field) => field in input).map((field) => {
      const value = input[field]
      if (field === 'customer' || field === 'assigned_to') {
        if (value !== null && value !== '' && (typeof value !== 'string' || !isUuid(value))) throw new ApiError('invalid-request', 'Choose a valid relationship identifier.')
        return [field, value || null]
      }
      if (typeof value !== 'string') throw new ApiError('invalid-request', 'Record text fields must be strings.')
      return [field, value]
    }))
  }
  return {
    count(status: string = '', options?: ServiceRequestOptions) {
      return client.request({ path, method: 'GET', query: { page: 1, page_size: 1, status: kind === 'leads' ? status || undefined : undefined } },
        (payload) => decodeDjangoPage(payload, decode).count, options)
    },
    list(page: number, status: string, options?: ServiceRequestOptions) {
      return client.request({ path, method: 'GET', query: { page, page_size: 20, status: kind === 'leads' ? status || undefined : undefined } },
        (payload) => decodeDjangoPage(payload, decode), options)
    },
    retrieve(id: string, options?: ServiceRequestOptions) {
      return client.request({ path: path + encodeURIComponent(id) + '/', method: 'GET' }, (payload) => decodeIdentity(payload, id), options)
    },
    create(input: RecordInput, options?: ServiceRequestOptions) {
      return client.request({ path, method: 'POST', json: body(input) }, (payload) => decode(unwrapDjango(payload)), options)
    },
    update(id: string, input: RecordInput, options?: ServiceRequestOptions) {
      return client.request({ path: path + encodeURIComponent(id) + '/', method: 'PATCH', json: body(input) },
        (payload) => decodeIdentity(payload, id), options)
    },
  }
}
export const isUuid = (value: string) => /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)
