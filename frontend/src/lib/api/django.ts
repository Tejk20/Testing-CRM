import { ApiError, toServiceError } from './errors.ts'

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0

export function unwrapDjango(payload: unknown): unknown {
  if (!isRecord(payload) || payload.success !== true || !('data' in payload)) {
    throw new ApiError('invalid-response', 'Expected the Django success envelope.')
  }
  return payload.data
}

const messages: Record<string, string> = {
  INVALID_CREDENTIALS: 'The email or password is incorrect.',
  VALIDATION_ERROR: 'Please check the submitted information.',
  THROTTLED: 'Too many attempts. Please wait before trying again.',
  LICENSE_MISSING: 'This organization does not have a license.',
  LICENSE_EXPIRED: 'This organization’s license is inactive or expired.',
  MODULE_NOT_LICENSED: 'This organization’s plan does not include this module.',
  PERMISSION_DENIED: 'Your membership or role does not allow this action.',
  TOKEN_NOT_VALID: 'Your session has expired. Please sign in again.',
  AUTHENTICATION_FAILED: 'Your session is no longer valid. Please sign in again.',
}
const fieldLabels: Record<string, string> = {
  email: 'Email', password: 'Password', full_name: 'Full name', organization_name: 'Organization',
  name: 'Name', phone: 'Phone', company_name: 'Company', gst_number: 'GST number',
  address: 'Address', notes: 'Notes', source: 'Source', status: 'Status',
  estimated_value: 'Estimated value', customer: 'Customer', assigned_to: 'Assignee', non_field_errors: 'Details',
}

export class DjangoApiError extends ApiError {
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super('http', message, { status })
    this.code = code
  }
}

/** Only known codes and serializer fields are exposed; arbitrary server diagnostics stay hidden. */
export function decodeDjangoError(payload: unknown, status: number): ApiError {
  if (!isRecord(payload) || payload.success !== false || !isRecord(payload.error) || !isText(payload.error.code)) {
    return new ApiError('http', 'The API request failed.', { status })
  }
  const code = payload.error.code
  let message = messages[code] ?? toServiceError(new ApiError('http', '', { status })).message
  if (code === 'VALIDATION_ERROR' && isRecord(payload.error.details)) {
    const details: string[] = []
    for (const [field, value] of Object.entries(payload.error.details)) {
      const label = fieldLabels[field]
      if (!label || !Array.isArray(value)) continue
      const text = value.filter((item): item is string => typeof item === 'string')
        .slice(0, 2).map((item) => item.slice(0, 240)).join(' ')
      if (text) details.push(label + ': ' + text)
    }
    if (details.length) message += ' ' + details.slice(0, 6).join(' ')
  }
  return new DjangoApiError(status, code, message)
}

export function djangoErrorMessage(cause: unknown): string {
  return cause instanceof DjangoApiError ? cause.message : toServiceError(cause).message
}

export type DjangoPage<Row> = { count: number; next: string | null; previous: string | null; results: Row[] }
export function decodeDjangoPage<Row>(payload: unknown, decodeRow: (value: unknown) => Row): DjangoPage<Row> {
  const data = unwrapDjango(payload)
  if (!isRecord(data) || !Number.isSafeInteger(data.count) || Number(data.count) < 0
    || !(data.next === null || isText(data.next)) || !(data.previous === null || isText(data.previous))
    || !Array.isArray(data.results)) throw new ApiError('invalid-response', 'Invalid Django pagination.')
  return { count: Number(data.count), next: data.next, previous: data.previous, results: data.results.map(decodeRow) }
}
