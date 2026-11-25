
import {
  BarChart3,
  FileText,
  Landmark,
  LayoutDashboard,
  Mail,
  PackageOpen,
  Settings,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react'
import { NavLink, useLocation } from 'react-router'
import { moduleRoutes, type ModulePath } from '@/config/routes.ts'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { liveNavigation } from '@/features/auth/live/moduleAccess.ts'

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
      ? liveNavigation(identity)
      : []
    : moduleRoutes

  return (
    <nav aria-label="Primary navigation">
      <ul className="space-y-0.5 px-2">
        {visibleRoutes.map((route, index) => {
          const Icon = iconMap[route.path]
          const group = 'group' in route ? String(route.group) : ''
          const previous = visibleRoutes[index - 1]
          const previousGroup = previous && 'group' in previous ? String(previous.group) : ''

          return (
            <li key={route.path} className="group relative">
              {!collapsed && group && group !== previousGroup && <p className="px-3 pb-2 pt-5 text-[10px] font-semibold uppercase tracking-wider text-muted">{group}</p>}
              <NavLink
                to={prefix + route.path}
                aria-label={collapsed ? route.label : undefined}
                title={collapsed ? route.label : undefined}
                onClick={onNavigate}
                className={({ isActive }) =>
                  [
                    'relative flex min-h-11 items-center rounded-md py-2.5 text-sm transition-colors',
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

            </li>
          )
        })}
        {isLive && identity && (
          <li>
            <NavLink
              to="/live/excel-email-campaign"
              aria-label={collapsed ? 'Excel email campaign' : undefined}
              title={collapsed ? 'Excel email campaign' : undefined}
              onClick={onNavigate}
              className={({ isActive }) => `flex min-h-11 items-center rounded-md text-sm ${collapsed ? 'justify-center px-2' : 'gap-3 px-3'} ${isActive ? 'bg-canvas font-semibold text-ink' : 'text-muted hover:bg-canvas hover:text-ink'}`}
            >
              <Mail size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
              {!collapsed && <span className="truncate">Excel email campaign</span>}
            </NavLink>
          </li>
        )}
      </ul>
    </nav>
  )
}
