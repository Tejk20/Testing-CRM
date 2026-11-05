const configuredName = import.meta.env.VITE_APP_NAME?.trim()
const configuredApiBase = import.meta.env.VITE_API_BASE_URL?.trim()

export const env = {
  appName: configuredName && configuredName.length > 0 ? configuredName : 'Analytical CRM',
  apiBaseUrl: configuredApiBase && configuredApiBase.length > 0 ? configuredApiBase : '',
} as const
