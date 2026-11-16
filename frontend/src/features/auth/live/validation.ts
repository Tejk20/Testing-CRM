import { emailError, type FieldErrors } from '../../../lib/forms/validation.ts'
import type { LiveLoginInput, LiveRegistrationInput } from './types.ts'

export function validateLiveLogin(values: LiveLoginInput): FieldErrors<LiveLoginInput> {
  const errors: FieldErrors<LiveLoginInput> = {}
  const email = emailError(values.email)
  if (email) errors.email = email
  if (!values.password) errors.password = 'Enter your password.'
  return errors
}
export type LiveRegistrationValues = LiveRegistrationInput & { confirmPassword: string }
export function validateLiveRegistration(values: LiveRegistrationValues): FieldErrors<LiveRegistrationValues> {
  const errors: FieldErrors<LiveRegistrationValues> = { ...validateLiveLogin(values) }
  if (!values.organization_name.trim()) errors.organization_name = 'Enter an organization name.'
  else if (values.organization_name.trim().length > 200) errors.organization_name = 'Use 200 characters or fewer.'
  if (!values.full_name.trim()) errors.full_name = 'Enter your full name.'
  else if (values.full_name.trim().length > 150) errors.full_name = 'Use 150 characters or fewer.'
  if (values.password && values.password.length < 8) errors.password = 'Use at least 8 characters.'
  if (values.confirmPassword !== values.password || !values.confirmPassword) errors.confirmPassword = 'The passwords must match.'
  return errors
}
