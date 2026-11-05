export type ModuleRoute = {
  readonly path: string
  readonly label: string
  readonly description: string
}

export const moduleRoutes = [
  {
    path: '/dashboard',
    label: 'Dashboard',
    description: 'Role-based home for CEO, Sales, Accounts, Operations, and Admin.',
  },
  {
    path: '/crm',
    label: 'CRM',
    description: 'Accounts, contacts, and the sales pipeline.',
  },
  {
    path: '/sales',
    label: 'Sales',
    description: 'Orders, targets, and sales performance.',
  },
  {
    path: '/finance',
    label: 'Finance',
    description: 'Receivables, payables, and margins.',
  },
  {
    path: '/operations',
    label: 'Operations',
    description: 'Fulfilment and day-to-day operating work.',
  },
  {
    path: '/analytics',
    label: 'Analytics',
    description: 'Cross-module analysis of ingested business data.',
  },
  {
    path: '/reports',
    label: 'Reports',
    description: 'Saved views and scheduled report output.',
  },
  {
    path: '/automation',
    label: 'Automation',
    description: 'Rules and scheduled jobs.',
  },
  {
    path: '/settings',
    label: 'Settings',
    description: 'Organisation, access, and workspace preferences.',
  },
] as const satisfies readonly ModuleRoute[]

export type ModulePath = (typeof moduleRoutes)[number]['path']

export function moduleRoute(path: ModulePath): ModuleRoute {
  const route = moduleRoutes.find((item) => item.path === path)
  if (!route) {
    throw new Error(`Missing route config for ${path}.`)
  }
  return route
}
