import type { ModulePath } from '@/config/routes.ts'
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
  if (path === '/dashboard') return true

  const requirements = modulePermissions[path]

  // Modules without an agreed permission mapping are CEO-only for now.
  if (!requirements) return identity.role === 'ceo'

  return requirements.some(({ resource, action }) =>
    hasPermission(identity, resource, action),
  )
}