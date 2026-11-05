import { createApiClient } from '../lib/api/client.ts'
import { env } from './env.ts'

/** Shared transport only. Importing this does not enable live services or make a request. */
export const apiClient = createApiClient({
  baseUrl: env.apiBaseUrl,
  timeoutMs: env.apiTimeoutMs,
})
