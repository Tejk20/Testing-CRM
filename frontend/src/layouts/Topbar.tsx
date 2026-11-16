import { Building2, ChevronRight, Menu } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { demoWorkspace } from '@/config/workspace.ts'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { liveHome } from '@/features/auth/live/navigation.ts'
import { navigationContext } from './navigationContext.ts'
import { ThemeToggle } from '@/components/ThemeToggle.tsx'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns the module route entry that matches the current pathname, if any. */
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
  const { pathname, search } = useLocation()
  const context = navigationContext(pathname, search)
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
          className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:hidden"
        >
          <Menu size={20} aria-hidden="true" />
        </button>

        {/* Current module name — provides page-level context in the topbar */}
        <div className="min-w-0"><nav aria-label="Breadcrumbs" className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink-soft">
          {live && context.parent && <><Link to={context.parent.to} className="hidden rounded-sm text-muted hover:text-ink sm:inline">{context.parent.label}</Link><ChevronRight size={13} aria-hidden="true" className="hidden shrink-0 text-muted sm:block" /></>}
          <span aria-current="page" className="truncate">{context.title}</span>
        </nav>{live && identity?.role !== 'ceo' && <p className="max-w-36 truncate text-xs text-muted sm:hidden">{identity?.organization.name}</p>}</div>
      </div>

      {/* Identity and connection controls; notification/profile icons remain demo placeholders. */}
      <div className="flex shrink-0 items-center gap-0.5">
        <ThemeToggle />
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
        {live ? <><Link to="/dashboard" className="hidden rounded px-2 py-1.5 text-xs font-medium underline underline-offset-4 sm:inline-flex">Demo</Link><button type="button" aria-label="Sign out locally" onClick={() => { session.signOut(); navigate('/connect/login', { replace: true, state: null }) }} title="Clear this browser session. Server tokens are not revoked." className="min-h-11 rounded px-2 py-1.5 text-xs font-medium underline underline-offset-4"><span className="hidden sm:inline">Sign out locally</span><span className="sm:hidden">Sign out</span></button></> : <Link to={identity ? liveHome(identity) : '/connect/login'} className="rounded px-2 py-1.5 text-xs font-medium underline underline-offset-4">{identity ? 'Organization' : 'Connect'}</Link>}

        {live && <button type="button" aria-label="Refresh access" disabled={accessStatus !== 'ready'} onClick={() => { void session.refreshIdentity().catch(() => {}) }} className="min-h-11 rounded px-2 text-xs font-medium underline underline-offset-4 disabled:opacity-50"><span className="hidden sm:inline">Refresh access</span><span className="sm:hidden">Access</span></button>}

      </div>
    </header>
  )
}
