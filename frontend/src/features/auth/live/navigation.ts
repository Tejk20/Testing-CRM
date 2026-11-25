import type { Identity } from './types.ts'
import { canAccessModule } from './moduleAccess.ts'
import { hasPermission } from './session.ts'
import type { ModulePath } from '../../../config/routes.ts'

const preferred: Record<Identity['role'], ModulePath> = { ceo: '/dashboard', sales: '/sales', accounts: '/finance', operations: '/operations', admin: '/settings' }
export function liveHome(identity: Identity): string {
  const target = preferred[identity.role]
  if (canAccessModule(identity, target)) return '/live' + target
  const fallback = (['/crm', '/sales', '/finance', '/operations', '/settings'] as const).find((path) => canAccessModule(identity, path))
  return fallback ? '/live' + fallback : '/live/access'
}
/** Only known, permitted frontend routes can be used as post-login destinations. */
export function liveDestination(identity: Identity, requested?: unknown): string {
  if (typeof requested !== 'string' || !requested.startsWith('/live/') || requested.includes('\\')) return liveHome(identity)
  const url = new URL(requested, 'https://frontend.invalid')
  const path = url.pathname.slice('/live'.length)
  if (path === '/dashboard') return canAccessModule(identity, '/dashboard') ? url.pathname + url.search : liveHome(identity)
  if (path === '/access') return liveHome(identity)
  if (path === '/excel-email-campaign') return url.pathname + url.search
  if (path === '/marketing-performance') return ['ceo', 'admin', 'sales'].includes(identity.role) ? url.pathname + url.search : liveHome(identity)
  if ((path === '/sales/leads' || path.startsWith('/sales/prospects')) && !hasPermission(identity, 'leads', 'read')) return liveHome(identity)
  if (path.startsWith('/sales/bookings') && !hasPermission(identity, 'deals', 'read')) return liveHome(identity)
  if (path === '/sales/bookings/new' && !hasPermission(identity, 'deals', 'create')) return liveHome(identity)
  if (/^\/sales\/prospects\/[^/]+\/convert$/.test(path) && ![['leads', 'update'], ['customers', 'read'], ['deals', 'read'], ['deals', 'update']].every(([resource, action]) => hasPermission(identity, resource!, action!))) return liveHome(identity)
  if (path.startsWith('/sales/customers') && !hasPermission(identity, 'customers', 'read')) return liveHome(identity)
  const module = (['/crm', '/sales', '/finance', '/operations', '/analytics', '/reports', '/automation', '/settings'] as const)
    .find((module) => path === module || (module === '/crm' && /^\/crm\/[^/]+$/.test(path)) || (module === '/sales' && (/^\/sales\/(leads|prospects|bookings|customers)$/.test(path) || /^\/sales\/prospects\/[^/]+(\/convert)?$/.test(path) || /^\/sales\/customers\/[^/]+$/.test(path) || path === '/sales/bookings/new')))
  return module && canAccessModule(identity, module) ? url.pathname + url.search : liveHome(identity)
}
