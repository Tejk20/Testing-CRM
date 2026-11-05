import { Bell, Building2, ChevronDown, Menu, User } from 'lucide-react'
import { useLocation } from 'react-router'
import { moduleRoutes } from '@/config/routes.ts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns the module route entry that matches the current pathname, if any. */
function useCurrentModule() {
  const { pathname } = useLocation()
  return moduleRoutes.find((r) => pathname.startsWith(r.path)) ?? null
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TopbarProps = {
  /** Opens the mobile navigation drawer. */
  onMenuClick: () => void
}

// ---------------------------------------------------------------------------
// Topbar
// ---------------------------------------------------------------------------

export function Topbar({ onMenuClick }: TopbarProps) {
  const module = useCurrentModule()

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
          aria-expanded={false}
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

      {/* ── Right: placeholder controls ─────────────────────────────────── */}
      {/*
        These controls are UI placeholders. They are styled to match the final
        design intent but have no active functionality yet. Each button carries
        a title and an aria-label that makes the placeholder status explicit.
      */}
      <div className="flex items-center gap-0.5">
        {/* Organisation selector placeholder */}
        <button
          type="button"
          title="Organisation selector — not yet functional"
          aria-label="Organisation selector (placeholder)"
          className="hidden sm:flex items-center gap-1.5 rounded px-2.5 py-1.5 text-sm text-ink-soft hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          <Building2 size={15} aria-hidden="true" className="shrink-0 text-muted" />
          <span>Snatcho Labs</span>
          <ChevronDown size={13} aria-hidden="true" className="text-muted" />
        </button>

        {/* Notifications placeholder */}
        <button
          type="button"
          title="Notifications — not yet functional"
          aria-label="Notifications (placeholder)"
          className="relative rounded p-1.5 text-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          <Bell size={18} aria-hidden="true" />
          {/* Visual unread badge — decorative only */}
          <span
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent"
            aria-hidden="true"
          />
        </button>

        {/* User profile placeholder */}
        <button
          type="button"
          title="User profile — not yet functional"
          aria-label="User profile (placeholder)"
          className="ml-1 flex h-7 w-7 items-center justify-center rounded-full bg-forest text-xs font-semibold text-paper hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
        >
          <User size={14} aria-hidden="true" />
          <span className="sr-only">User menu</span>
        </button>
      </div>
    </header>
  )
}
