import type { FieldErrors } from '../../lib/forms/validation.ts'
import type { OrganizationValues } from './types.ts'

export const currencyOptions = [
  { value: 'INR', label: 'INR — Indian rupee' },
  { value: 'USD', label: 'USD — US dollar' },
  { value: 'EUR', label: 'EUR — Euro' },
  { value: 'GBP', label: 'GBP — Pound sterling' },
]

export const timeZoneOptions = [
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata' },
  { value: 'UTC', label: 'UTC' },
  { value: 'Europe/London', label: 'Europe/London' },
  { value: 'America/New_York', label: 'America/New_York' },
]

export function validateOrganization(values: OrganizationValues): FieldErrors<OrganizationValues> {
  const errors: FieldErrors<OrganizationValues> = {}
  for (const key of ['organizationName', 'companyName'] as const) {
    if (!values[key].trim()) errors[key] = key === 'organizationName' ? 'Enter an organization name.' : 'Enter a company name.'
    else if (values[key].trim().length > 120) errors[key] = 'Use 120 characters or fewer.'
  }
  if (!currencyOptions.some((option) => option.value === values.currency)) errors.currency = 'Choose a listed demo currency.'
  if (!timeZoneOptions.some((option) => option.value === values.timeZone)) errors.timeZone = 'Choose a listed demo time zone.'
  return errors
}
