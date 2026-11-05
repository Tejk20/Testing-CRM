export type ApiErrorKind = 'configuration' | 'invalid-request' | 'network' | 'timeout' | 'http' | 'invalid-response'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null

  constructor(kind: ApiErrorKind, message: string, options: { status?: number; cause?: unknown } = {}) {
    super(message, { cause: options.cause })
    this.name = 'ApiError'
    this.kind = kind
    this.status = options.status ?? null
  }
}

export type ServiceError = {
  readonly kind: ApiErrorKind | 'unknown'
  readonly status: number | null
  readonly message: string
  readonly retryable: boolean
}

/** Do not display transport exceptions or unconfirmed backend error envelopes to users. */
export function toServiceError(cause: unknown): ServiceError {
  if (!(cause instanceof ApiError)) {
    return { kind: 'unknown', status: null, message: 'Data could not be loaded. Try again.', retryable: true }
  }

  const base = { kind: cause.kind, status: cause.status }
  switch (cause.kind) {
    case 'configuration':
      return { ...base, message: 'Live data is not configured for this workspace.', retryable: false }
    case 'invalid-request':
      return { ...base, message: 'The request could not be prepared. Check the supplied information.', retryable: false }
    case 'network':
      return { ...base, message: 'Unable to reach the data service. Check your connection and try again.', retryable: true }
    case 'timeout':
      return { ...base, message: 'The data request timed out. Try again.', retryable: true }
    case 'invalid-response':
      return { ...base, message: 'The data service returned an unexpected response. Try again.', retryable: true }
    case 'http': {
      if (cause.status === 401) return { ...base, message: 'Sign-in is required to load this data.', retryable: false }
      if (cause.status === 403) return { ...base, message: 'You do not have access to this data.', retryable: false }
      if (cause.status === 404) return { ...base, message: 'The requested data was not found.', retryable: false }
      if (cause.status === 429) return { ...base, message: 'Too many requests. Try again shortly.', retryable: true }
      const retryable = cause.status === 408 || (cause.status !== null && cause.status >= 500)
      return { ...base, message: retryable ? 'The data service is unavailable. Try again.' : 'The data request was rejected. Check the supplied information.', retryable }
    }
  }
}
