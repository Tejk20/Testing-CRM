
import {
  BarChart3,
  FileText,
  Landmark,
  LayoutDashboard,
  PackageOpen,
  Settings,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react'
import { NavLink, useLocation } from 'react-router'
import { moduleRoutes, type ModulePath } from '@/config/routes.ts'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { canAccessModule } from '@/features/auth/live/moduleAccess.ts'

const iconMap: Record<ModulePath, typeof LayoutDashboard> = {
  '/dashboard': LayoutDashboard,
  '/crm': Users,
  '/sales': TrendingUp,
  '/finance': Landmark,
  '/operations': PackageOpen,
  '/analytics': BarChart3,
  '/reports': FileText,
  '/automation': Zap,
  '/settings': Settings,
}

type ModuleNavProps = {
  collapsed?: boolean
  onNavigate?: () => void
}

export function ModuleNav({
  collapsed = false,
  onNavigate,
}: ModuleNavProps) {
  const { pathname } = useLocation()
  const { identity } = useLiveSession()

  const isLive =
    pathname === '/live' || pathname.startsWith('/live/')

  const prefix = isLive ? '/live' : ''

  const visibleRoutes = isLive
    ? identity
      ? moduleRoutes.filter((route) =>
          canAccessModule(identity, route.path),
        )
      : []
    : moduleRoutes

  return (
    <nav aria-label="Primary navigation">
      <ul className="space-y-0.5 px-2">
        {visibleRoutes.map((route) => {
          const Icon = iconMap[route.path]

          return (
            <li key={route.path} className="group relative">
              <NavLink
                to={prefix + route.path}
                aria-label={collapsed ? route.label : undefined}
                onClick={onNavigate}
                className={({ isActive }) =>
                  [
                    'relative flex items-center rounded-sm py-2 text-sm transition-colors',
                    collapsed
                      ? 'justify-center px-2'
                      : 'gap-3 px-3',
                    isActive
                      ? 'bg-canvas font-semibold text-ink'
                      : 'text-muted hover:bg-canvas hover:text-ink',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r-sm bg-accent"
                        aria-hidden="true"
                      />
                    )}

                    <Icon
                      size={18}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className={`shrink-0 transition-colors ${
                        isActive ? 'text-accent' : ''
                      }`}
                    />

                    {!collapsed && (
                      <span className="truncate">
                        {route.label}
                      </span>
                    )}
                  </>
                )}
              </NavLink>

              {collapsed && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-paper opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  {route.label}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
