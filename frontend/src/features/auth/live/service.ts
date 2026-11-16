import type { ApiClient } from '../../../lib/api/client.ts'
import { ApiError } from '../../../lib/api/errors.ts'
import { isRecord, isText, unwrapDjango } from '../../../lib/api/django.ts'
import type { DjangoAuthService, Identity, Organization, Tokens } from './types.ts'

function invalid(): never { throw new ApiError('invalid-response', 'Invalid authentication response.') }
export function decodeTokens(value: unknown): Tokens {
  if (!isRecord(value) || !isText(value.access) || !isText(value.refresh)) return invalid()
  return { access: value.access, refresh: value.refresh }
}
function organization(value: unknown): Organization {
  if (!isRecord(value) || !isText(value.id) || !isText(value.name)) return invalid()
  return { id: value.id, name: value.name }
}
export function decodeIdentity(payload: unknown): Identity {
  const data = unwrapDjango(payload)
  if (!isRecord(data) || !isRecord(data.user) || !isText(data.user.id) || !isText(data.user.email)
    || typeof data.user.full_name !== 'string'
    || !['ceo', 'admin', 'sales', 'accounts', 'operations'].includes(String(data.role))
    || !Array.isArray(data.permissions) || !data.permissions.every((item) => typeof item === 'string')) return invalid()
  return { user: { id: data.user.id, email: data.user.email, full_name: data.user.full_name },
    organization: organization(data.organization), role: data.role as Identity['role'], permissions: [...data.permissions] }
}

/** Paths and snake_case payloads come directly from backend/apps/accounts/. */
export function createDjangoAuthService(client: ApiClient): DjangoAuthService {
  return {
    login(input, options) {
      return client.request({ path: '/api/v1/auth/login/', method: 'POST', json: input }, (payload) => {
        const data = unwrapDjango(payload)
        if (!isRecord(data)) return invalid()
        if (data.requires_org_selection === true && Array.isArray(data.organizations) && data.organizations.length) {
          return { requires_org_selection: true, organizations: data.organizations.map(organization) }
        }
        if (data.requires_org_selection === false) return { requires_org_selection: false, tokens: decodeTokens(data.tokens) }
        return invalid()
      }, options)
    },
    register(input, options) {
      return client.request({ path: '/api/v1/auth/register-organization/', method: 'POST', json: input }, (payload) => {
        const data = unwrapDjango(payload)
        if (!isRecord(data)) return invalid()
        return { organization: organization(data.organization), tokens: decodeTokens(data.tokens) }
      }, options)
    },
    refresh(refresh, options) {
      return client.request({ path: '/api/v1/auth/refresh/', method: 'POST', json: { refresh } },
        (payload) => decodeTokens(unwrapDjango(payload)), options)
    },
    me(access, options) {
      return client.request({ path: '/api/v1/auth/me/', method: 'GET', headers: { Authorization: 'Bearer ' + access } },
        decodeIdentity, options)
    },
  }
}
