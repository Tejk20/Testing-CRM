import { emailError, type FieldErrors } from '../../lib/forms/validation.ts'
import { isUuid, leadStatuses, type BusinessRecord, type ResourceKind } from './service.ts'

export type RecordField = { name: string; label: string; type?: 'email' | 'number' | 'textarea' | 'status'; maxLength?: number; required?: boolean }
const common: RecordField[] = [
  { name: 'name', label: 'Name', maxLength: 200, required: true },
  { name: 'email', label: 'Email', type: 'email' }, { name: 'phone', label: 'Phone', maxLength: 30 },
]
export function recordFields(kind: ResourceKind): RecordField[] {
  return [...common, ...(kind === 'customers' ? [
    { name: 'company_name', label: 'Company name', maxLength: 200 },
    { name: 'gst_number', label: 'GST number', maxLength: 20 },
    { name: 'address', label: 'Address', type: 'textarea' as const },
    { name: 'notes', label: 'Notes', type: 'textarea' as const },
  ] : [
    { name: 'source', label: 'Source', maxLength: 60 }, { name: 'status', label: 'Status', type: 'status' as const },
    { name: 'estimated_value', label: 'Estimated value', type: 'number' as const },
  ])]
}
export function recordValues(kind: ResourceKind, record?: BusinessRecord): Record<string, string> {
  const value = record as Record<string, unknown> | undefined
  return { ...Object.fromEntries(recordFields(kind).map((field) => {
    const current = value?.[field.name]
    return [field.name, typeof current === 'string' ? current : field.name === 'status' ? 'new' : field.name === 'estimated_value' ? '0.00' : '']
  })), ...(kind === 'leads' ? { customer: typeof value?.customer === 'string' ? value.customer : '', assigned_to: typeof value?.assigned_to === 'string' ? value.assigned_to : '' } : {}) }
}
export function validateRecord(kind: ResourceKind, values: Record<string, string>): FieldErrors<Record<string, string>> {
  const errors: FieldErrors<Record<string, string>> = {}
  for (const field of recordFields(kind)) {
    const value = values[field.name] ?? ''
    if (field.required && !value.trim()) errors[field.name] = 'Enter a name.'
    else if (field.maxLength && value.length > field.maxLength) errors[field.name] = 'Use ' + field.maxLength + ' characters or fewer.'
    else if (field.type === 'email' && value.trim()) errors[field.name] = emailError(value)
    else if (field.type === 'status' && !leadStatuses.includes(value as typeof leadStatuses[number])) errors[field.name] = 'Choose a listed status.'
    else if (field.type === 'number' && !/^-?\d{1,12}(\.\d{1,2})?$/.test(value)) errors[field.name] = 'Enter a number with up to 12 whole digits and 2 decimal places.'
  }
  if (kind === 'leads') for (const field of ['customer', 'assigned_to']) {
    const value = values[field]
    if (value && !isUuid(value)) errors[field] = 'Choose a valid relationship.'
  }
  // Only actual errors should be keys: the shared form focuses the first keyed field.
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message !== undefined))
}

/** PATCH preserves existing relationships unless the user explicitly changes them. */
export function recordMutationValues(kind: ResourceKind, values: Record<string, string>, record?: BusinessRecord) {
  const result = { ...values }
  if (kind === 'leads' && record && 'customer' in record) {
    for (const field of ['customer', 'assigned_to'] as const) if (result[field] === (record[field] ?? '')) delete result[field]
  }
  return result
}
