import { ApiError } from './errors.ts'
import { throwIfAborted } from '../browser/abort.ts'

export const DEFAULT_API_TIMEOUT_MS = 15_000

export type ServiceRequestOptions = { signal?: AbortSignal }
export type ResponseDecoder<Result> = (payload: unknown) => Result

export type ApiRequest = {
  /** A backend-confirmed path, relative to the configured origin. No routes are supplied here. */
  path: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Readonly<Record<string, string | number | boolean | null | undefined>>
  headers?: HeadersInit
  json?: unknown
  formData?: FormData
  timeoutMs?: number
  /** Leave unset until the backend session/CORS contract specifies otherwise. */
  credentials?: RequestCredentials
}

export type ApiClient = {
  request<Result>(request: ApiRequest, decode: ResponseDecoder<Result>, options?: ServiceRequestOptions): Promise<Result>
}

type ApiClientConfig = {
  baseUrl: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
  decodeError?: (payload: unknown, status: number) => ApiError
}

function requestUrl(baseUrl: string, request: ApiRequest): URL {
  let base: URL
  try {
    base = new URL(baseUrl.trim())
  } catch (cause) {
    throw new ApiError('configuration', 'A valid API origin is required.', { cause })
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new ApiError('configuration', 'The API base URL must be an HTTP(S) origin without credentials, path, query or fragment.')
  }
  const path = request.path.trim()
  if (!path || /^[a-z][a-z\d+.-]*:/i.test(path) || path.startsWith('//') || path.includes('\\')) {
    throw new ApiError('invalid-request', 'A relative API path is required.')
  }
  const url = new URL(path, `${base.origin}/`)
  if (url.origin !== base.origin || url.hash) throw new ApiError('invalid-request', 'API requests must stay on the configured origin and omit fragments.')
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value === null || value === undefined) continue
    if (typeof value === 'number' && !Number.isFinite(value)) throw new ApiError('invalid-request', 'Query values must be finite.')
    url.searchParams.set(key, String(value))
  }
  return url
}

/** Creation is safe with an empty origin. Only an explicit request validates config or uses fetch. */
export function createApiClient(config: ApiClientConfig): ApiClient {
  return {
    async request(request, decode, { signal } = {}) {
      throwIfAborted(signal)
      const url = requestUrl(config.baseUrl, request)
      const timeoutMs = request.timeoutMs ?? config.timeoutMs ?? DEFAULT_API_TIMEOUT_MS
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
        throw new ApiError('configuration', 'API timeout must be a positive timer-safe integer.')
      }
      const hasJson = request.json !== undefined
      const hasForm = request.formData !== undefined
      if ((hasJson && hasForm) || (request.method === 'GET' && (hasJson || hasForm))) {
        throw new ApiError('invalid-request', 'Specify one request body, and do not attach a body to GET.')
      }

      const headers = new Headers(request.headers)
      if (!headers.has('Accept')) headers.set('Accept', 'application/json')
      let body: string | FormData | undefined
      if (hasForm) {
        body = request.formData
        // The browser supplies the multipart boundary. Field names remain the adapter's responsibility.
        headers.delete('Content-Type')
      } else if (hasJson) {
        try {
          body = JSON.stringify(request.json)
          if (body === undefined) throw new Error('The body is not JSON serializable.')
        } catch (cause) {
          throw new ApiError('invalid-request', 'The request body cannot be serialized.', { cause })
        }
        if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
      }

      const controller = new AbortController()
      const cancel = () => controller.abort(signal?.reason)
      throwIfAborted(signal)
      signal?.addEventListener('abort', cancel, { once: true })
      let timedOut = false
      const timeout = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeoutMs)

      try {
        const response = await (config.fetchImpl ?? fetch)(url, {
          method: request.method,
          headers,
          body,
          credentials: request.credentials,
          signal: controller.signal,
        })
        throwIfAborted(controller.signal)
        if (!response.ok) {
          let failure = new ApiError('http', 'The API request failed.', { status: response.status })
          if (config.decodeError) {
            try {
              failure = config.decodeError(await response.json(), response.status)
            } catch {
              // Non-JSON/unrecognized errors keep the safe generic HTTP classification.
            }
          }
          throwIfAborted(controller.signal)
          throw failure
        }

        let payload: unknown
        if (response.status !== 204) {
          const mediaType = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()
          if (mediaType && mediaType !== 'application/json' && !mediaType.endsWith('+json')) {
            throw new ApiError('invalid-response', 'Expected a JSON response.')
          }
          try {
            payload = await response.json()
          } catch (cause) {
            if (controller.signal.aborted) throw cause
            throw new ApiError('invalid-response', 'The response is not valid JSON.', { cause })
          }
        }
        throwIfAborted(controller.signal)
        try {
          return decode(payload)
        } catch (cause) {
          if (cause instanceof ApiError) throw cause
          throw new ApiError('invalid-response', 'The response could not be decoded.', { cause })
        }
      } catch (cause) {
        throwIfAborted(signal)
        if (timedOut) throw new ApiError('timeout', 'The API request timed out.', { cause })
        if (cause instanceof ApiError) throw cause
        throw new ApiError('network', 'The API request could not be completed.', { cause })
      } finally {
        clearTimeout(timeout)
        signal?.removeEventListener('abort', cancel)
      }
    },
  }
}
