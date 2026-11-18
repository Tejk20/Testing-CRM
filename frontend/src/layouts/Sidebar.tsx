import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { env } from '@/config/env.ts'
import { ModuleNav } from '@/layouts/ModuleNav.tsx'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns all keyboard-focusable descendants of `container`. */
function getFocusable(container: HTMLElement | null): HTMLElement[] {
  if (!container) return []
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), ' +
        'select:not([disabled]), textarea:not([disabled]), ' +
        '[tabindex]:not([tabindex="-1"])',
    ),
  )
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type SidebarProps = {
  /** Whether the desktop sidebar is in icon-only rail mode. */
  collapsed: boolean
  /** Toggle collapsed state (desktop only). */
  onToggleCollapse: () => void
  /** Whether the mobile drawer is open. */
  isOpen: boolean
  /** Close the mobile drawer. */
  onClose: () => void
}

// ---------------------------------------------------------------------------
// Brand lockup — shared between desktop header and mobile drawer header
// ---------------------------------------------------------------------------

function BrandLockup({ showText }: { showText: boolean }) {
  return (
    <>
      <span className="h-6 w-1 shrink-0 rounded-sm bg-accent" aria-hidden="true" />
      {showText && (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-ink">{env.appName}</p>
          <p className="text-xs text-muted">Snatcho Labs</p>
        </div>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

export function Sidebar({ collapsed, onToggleCollapse, isOpen, onClose }: SidebarProps) {
  const drawerRef = useRef<HTMLDivElement>(null)
  const prevFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!isOpen || typeof window.matchMedia !== 'function') return
    const desktop = window.matchMedia('(min-width: 768px)')
    const closeOnDesktop = () => { if (desktop.matches) onClose() }
    closeOnDesktop()
    desktop.addEventListener('change', closeOnDesktop)
    return () => desktop.removeEventListener('change', closeOnDesktop)
  }, [isOpen, onClose])

  // ── Focus management: save previous focus, move focus into drawer, restore on close ──
  useEffect(() => {
    if (!isOpen) return

    // Save element that had focus before the drawer opened
    prevFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    // Prevent background scroll while drawer is open
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // Move focus to the first focusable element inside the drawer
    const focusable = getFocusable(drawerRef.current)
    focusable[0]?.focus()

    return () => {
      document.body.style.overflow = previousOverflow
      // Restore focus to the element that triggered the drawer
      prevFocusRef.current?.focus()
    }
  }, [isOpen])

  // ── Keyboard: Escape to close + Tab focus trap ────────────────────────────
  useEffect(() => {
    if (!isOpen) return

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }

      if (e.key !== 'Tab') return

      const focusable = getFocusable(drawerRef.current)
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (!first || !last) return

      if (e.shiftKey) {
        // Shift+Tab on first → wrap to last
        if (document.activeElement === first) {
          e.preventDefault()
          last.focus()
        }
      } else {
        // Tab on last → wrap to first
        if (document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  return (
    <>
      {/* ════════════════════════════════════════════════════════════════════
          Desktop sidebar — always rendered, hidden below md breakpoint
      ══════════════════════════════════════════════════════════════════════*/}
      <aside
        id="sidebar"
        aria-label="Application sidebar"
        className={[
          'hidden md:flex flex-col h-full overflow-x-hidden',
          'border-r border-line bg-paper transition-[width] duration-200 ease-out',
          collapsed ? 'w-[var(--sidebar-w-collapsed)]' : 'w-[var(--sidebar-w)]',
        ].join(' ')}
      >
        {/* Brand header — height matches topbar for visual alignment */}
        <div
          className={[
            'flex shrink-0 items-center border-b border-line',
            'h-[var(--topbar-h)] px-4',
            collapsed ? 'justify-center gap-0' : 'gap-3',
          ].join(' ')}
        >
          <BrandLockup showText={!collapsed} />
        </div>

        {/* Navigation */}
        <div className="flex-1 overflow-y-auto py-3 sidebar-scroll">
          <ModuleNav collapsed={collapsed} />
        </div>

        {/* Collapse toggle */}
        <div className="shrink-0 border-t border-line px-2 py-2 flex justify-end">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            aria-controls="sidebar"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {collapsed ? (
              <ChevronRight size={15} aria-hidden="true" />
            ) : (
              <ChevronLeft size={15} aria-hidden="true" />
            )}
          </button>
        </div>
      </aside>

      {/* ════════════════════════════════════════════════════════════════════
          Mobile backdrop — rendered only when drawer is open
      ══════════════════════════════════════════════════════════════════════*/}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-overlay md:hidden"
          aria-hidden="true"
          onClick={onClose}
        />
      )}

      {/* ════════════════════════════════════════════════════════════════════
          Mobile drawer
          - `invisible` removes it from keyboard/AT focus when closed
          - Transform provides the slide animation
          - `aria-hidden` mirrors visibility for assistive technology
      ══════════════════════════════════════════════════════════════════════*/}
      <div
        ref={drawerRef}
        id="mobile-sidebar"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation menu"
        aria-hidden={!isOpen}
        tabIndex={-1}
        className={[
          'fixed inset-y-0 left-0 z-50 flex flex-col',
          'w-[var(--sidebar-w)] border-r border-line bg-paper',
          'transition-transform duration-200 ease-out md:hidden',
          isOpen ? 'translate-x-0 visible' : '-translate-x-full invisible',
        ].join(' ')}
      >
        {/* Drawer header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 h-[var(--topbar-h)]">
          <div className="flex items-center gap-3">
            <BrandLockup showText />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Navigation — passes onNavigate so the drawer closes after each link click */}
        <div className="flex-1 overflow-y-auto py-3 sidebar-scroll">
          <ModuleNav collapsed={false} onNavigate={onClose} />
        </div>
      </div>
    </>
  )
}
