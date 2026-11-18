import { moduleRoutes, type ModulePath } from '../../../config/routes.ts'
import type { Identity } from './types.ts'
import { hasPermission } from './session.ts'

type PermissionRequirement = {
  resource: string
  action: string
}

const modulePermissions: Partial<
  Record<ModulePath, PermissionRequirement[]>
> = {
  '/crm': [{ resource: 'customers', action: 'read' }],
  '/sales': [
    { resource: 'leads', action: 'read' },
    { resource: 'deals', action: 'read' },
  ],
  '/finance': [
    { resource: 'invoices', action: 'read' },
    { resource: 'payments', action: 'read' },
  ],
  '/operations': [
    { resource: 'orders', action: 'read' },
    { resource: 'bookings', action: 'read' },
  ],
  '/settings': [{ resource: 'settings', action: 'read' }],
}

export function canAccessModule(
  identity: Identity,
  path: ModulePath,
): boolean {
  if (path === '/dashboard') return identity.role === 'ceo'

  const requirements = modulePermissions[path]

  // Modules without an agreed permission mapping are CEO-only for now.
  if (!requirements) return identity.role === 'ceo'

  return requirements.some(({ resource, action }) =>
    hasPermission(identity, resource, action),
  )
}

/** Navigation advertises implemented workspaces, while existing placeholder URLs remain guarded. */
export function liveNavigation(identity: Identity) {
  return moduleRoutes.filter((route) => modulePermissions[route.path as keyof typeof modulePermissions] || route.path === '/dashboard')
    .filter((route) => canAccessModule(identity, route.path))
    .map((route) => ({ ...route, label: route.path === '/crm' ? 'Customers' : route.path === '/finance' ? 'Accounts' : route.path === '/settings' ? 'Administration' : route.label,
      group: route.path === '/dashboard' ? 'Overview' : route.path === '/settings' ? 'Administration' : 'Workspaces' }))
}
