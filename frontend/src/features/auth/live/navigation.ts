import type { Identity } from './types.ts'
import { canAccessModule } from './moduleAccess.ts'
import { hasPermission } from './session.ts'
import type { ModulePath } from '../../../config/routes.ts'

const preferred: Record<Identity['role'], ModulePath> = { ceo: '/dashboard', sales: '/sales', accounts: '/finance', operations: '/operations', admin: '/settings' }
export function liveHome(identity: Identity): string {
  const target = preferred[identity.role]
  if (canAccessModule(identity, target)) return '/live' + target
  const fallback = (['/crm', '/sales', '/finance', '/operations', '/settings'] as const).find((path) => canAccessModule(identity, path))
  return '/live' + (fallback ?? '/dashboard')
}
/** Only known, permitted frontend routes can be used as post-login destinations. */
export function liveDestination(identity: Identity, requested?: unknown): string {
  if (typeof requested !== 'string' || !requested.startsWith('/live/') || requested.includes('\\')) return liveHome(identity)
  const url = new URL(requested, 'https://frontend.invalid')
  const path = url.pathname.slice('/live'.length)
  if (path === '/dashboard') return requested
  if (path === '/sales/leads' && !hasPermission(identity, 'leads', 'read')) return liveHome(identity)
  const module = (['/crm', '/sales', '/finance', '/operations', '/analytics', '/reports', '/automation', '/settings'] as const)
    .find((module) => path === module || (module === '/crm' && /^\/crm\/[^/]+$/.test(path)) || (module === '/sales' && path === '/sales/leads'))
  return module && canAccessModule(identity, module) ? url.pathname + url.search : liveHome(identity)
}
