import { DEFAULT_API_TIMEOUT_MS } from '../lib/api/client.ts'

const configuredName = import.meta.env.VITE_APP_NAME?.trim()
const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim()
const configuredApiTimeout = import.meta.env.VITE_API_TIMEOUT_MS?.trim()

export const env = {
  appName: configuredName && configuredName.length > 0 ? configuredName : 'Analytical CRM',
  apiBaseUrl: configuredApiBase && configuredApiBase.length > 0 ? configuredApiBase : '',
  // Invalid values are reported by the client on request; they do not break demo mode.
  apiTimeoutMs: configuredApiTimeout ? Number(configuredApiTimeout) : DEFAULT_API_TIMEOUT_MS,
} as const
