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

// Map each module path to its icon. Using typeof LayoutDashboard as the
// shared component type — all lucide-react icons share the same signature.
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
  /** Render icon-rail only (collapsed desktop sidebar). */
  collapsed?: boolean
  /** Called after a nav link is activated — used by the mobile drawer to close. */
  onNavigate?: () => void
}

export function ModuleNav({ collapsed = false, onNavigate }: ModuleNavProps) {
  const { pathname } = useLocation()
  const prefix = pathname === '/live' || pathname.startsWith('/live/') ? '/live' : ''
  return (
    <nav aria-label="Primary navigation">
      <ul className="space-y-0.5 px-2">
        {moduleRoutes.map((route) => {
          const Icon = iconMap[route.path]
          return (
            <li key={route.path} className="group relative">
              <NavLink
                to={prefix + route.path}
                // When collapsed the visible label is hidden; aria-label
                // preserves the accessible name for keyboard and AT users.
                aria-label={collapsed ? route.label : undefined}
                onClick={onNavigate}
                className={({ isActive }) =>
                  [
                    'relative flex items-center rounded-sm py-2 text-sm transition-colors',
                    collapsed ? 'justify-center px-2' : 'gap-3 px-3',
                    isActive
                      ? 'bg-canvas font-semibold text-ink'
                      : 'text-muted hover:bg-canvas hover:text-ink',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    {/* Left-edge active indicator */}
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
                      className={`shrink-0 transition-colors ${isActive ? 'text-accent' : ''}`}
                    />
                    {/* Label — hidden in icon-rail mode */}
                    {!collapsed && <span className="truncate">{route.label}</span>}
                  </>
                )}
              </NavLink>

              {/* Tooltip for collapsed icon-rail — appears on hover/focus */}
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
