import { emailError, type FieldErrors } from '../../lib/forms/validation.ts'
import type { LoginInput, PasswordResetInput, RegistrationValues } from './types.ts'

export function validateLogin(values: LoginInput): FieldErrors<LoginInput> {
  const errors: FieldErrors<LoginInput> = {}
  const email = emailError(values.email)
  if (email) errors.email = email
  if (!values.password) errors.password = 'Enter a sample password to preview this form.'
  return errors
}

export function validateRegistration(values: RegistrationValues): FieldErrors<RegistrationValues> {
  const errors: FieldErrors<RegistrationValues> = { ...validateLogin(values) }
  if (!values.fullName.trim()) errors.fullName = 'Enter your name.'
  else if (values.fullName.trim().length > 80) errors.fullName = 'Use 80 characters or fewer.'
  // Demonstration-only input check; the backend team must confirm the production policy.
  if (values.password && values.password.length < 8) errors.password = 'Use at least 8 characters for this demo.'
  if (!values.confirmPassword) errors.confirmPassword = 'Repeat the sample password.'
  else if (values.password !== values.confirmPassword) errors.confirmPassword = 'The passwords do not match.'
  return errors
}

export function validatePasswordReset(values: PasswordResetInput): FieldErrors<PasswordResetInput> {
  const email = emailError(values.email)
  return email ? { email } : {}
}
