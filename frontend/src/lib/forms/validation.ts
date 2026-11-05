import { ApiError, toServiceError } from '../api/errors.ts'

export type FieldErrors<Values> = Partial<Record<keyof Values, string>>

export function emailError(value: string): string | undefined {
  const email = value.trim()
  if (!email) return 'Enter your email address.'
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Enter a valid email address.'
  return undefined
}

export function previewErrorMessage(cause: unknown): string {
  return cause instanceof ApiError
    ? toServiceError(cause).message
    : 'The preview could not be completed. Please try again.'
}
