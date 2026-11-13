import { Bell, Building2, Menu, User } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { moduleRoutes } from '@/config/routes.ts'
import { demoWorkspace } from '@/config/workspace.ts'
import { useLiveSession } from '@/features/auth/live/context.ts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns the module route entry that matches the current pathname, if any. */
function useCurrentModule() {
  const { pathname } = useLocation()
  const path = pathname.replace(/^\/live(?=\/|$)/, '')
  return moduleRoutes.find((r) => path.startsWith(r.path)) ?? null
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TopbarProps = {
  /** Opens the mobile navigation drawer. */
  onMenuClick: () => void
  menuOpen?: boolean
}

// ---------------------------------------------------------------------------
// Topbar
// ---------------------------------------------------------------------------

export function Topbar({ onMenuClick, menuOpen = false }: TopbarProps) {
  const module = useCurrentModule()
  const { pathname } = useLocation()
  const { session, identity, accessStatus } = useLiveSession()
  const navigate = useNavigate()
  const live = pathname.startsWith('/live/')

  return (
    <header
      className="flex h-[var(--topbar-h)] shrink-0 items-center justify-between border-b border-line bg-paper px-4 sm:px-5"
      aria-label="Application toolbar"
    >
      {/* ── Left: mobile hamburger + current module label ───────────────── */}
      <div className="flex min-w-0 items-center gap-3">
        {/* Hamburger — visible only below md breakpoint */}
        <button
          type="button"
          aria-label="Open navigation menu"
          aria-controls="mobile-sidebar"
          aria-expanded={menuOpen}
          onClick={onMenuClick}
          className="rounded p-1.5 text-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest md:hidden"
        >
          <Menu size={20} aria-hidden="true" />
        </button>

        {/* Current module name — provides page-level context in the topbar */}
        {module !== null && (
          <span className="truncate text-sm font-medium text-ink-soft">{module.label}</span>
        )}
      </div>

      {/* Identity and connection controls; notification/profile icons remain demo placeholders. */}
      <div className="flex shrink-0 items-center gap-0.5">
        {/* Never label SunRaj sample data as the signed-in organization's data. */}
        <div
          title={live ? 'Organization from Django. Switching requires a new sign-in.' : 'Demo workspace. Company switching is not connected.'}
          aria-label={live ? identity?.organization.name : `${demoWorkspace.companyName}, demo workspace`}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-sm text-ink-soft"
        >
          <Building2 size={15} aria-hidden="true" className="shrink-0 text-muted" />
          <span className="max-w-40 truncate">{live ? identity?.organization.name : demoWorkspace.companyName}</span>
          <span className="rounded border border-line px-1.5 py-0.5 text-[10px] text-muted">{live ? identity?.role : 'Demo'}</span>
        </div>
        {live ? <><Link to="/dashboard" className="rounded px-2 py-1.5 text-xs font-medium underline underline-offset-4">Demo</Link><button type="button" aria-label="Sign out locally" onClick={() => { session.signOut(); navigate('/connect/login', { replace: true, state: null }) }} title="Clear this browser session. Server tokens are not revoked." className="min-h-11 rounded px-2 py-1.5 text-xs font-medium underline underline-offset-4"><span className="hidden sm:inline">Sign out locally</span><span className="sm:hidden">Sign out</span></button></> : <Link to={identity ? '/live/dashboard' : '/connect/login'} className="rounded px-2 py-1.5 text-xs font-medium underline underline-offset-4">{identity ? 'Organization' : 'Connect'}</Link>}

        {live && <button type="button" aria-label="Refresh access" disabled={accessStatus !== 'ready'} onClick={() => { void session.refreshIdentity().catch(() => {}) }} className="min-h-11 rounded px-2 text-xs font-medium underline underline-offset-4 disabled:opacity-50"><span className="hidden sm:inline">Refresh access</span><span className="sm:hidden">Access</span></button>}

        {/* Notifications placeholder */}
        {!live && <button
          type="button"
          disabled
          title="Notifications — not yet functional"
          aria-label="Notifications (placeholder)"
          className="relative rounded p-1.5 text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          <Bell size={18} aria-hidden="true" />
          {/* Visual unread badge — decorative only */}
          <span
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent"
            aria-hidden="true"
          />
        </button>}

        {/* User profile placeholder */}
        {!live && <button
          type="button"
          disabled
          title="User profile — not yet functional"
          aria-label="User profile (placeholder)"
          className="ml-1 flex h-7 w-7 items-center justify-center rounded-full bg-forest text-xs font-semibold text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          <User size={14} aria-hidden="true" />
          <span className="sr-only">User menu</span>
        </button>}
      </div>
    </header>
  )
}
