import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { SkipLink } from '@/components/SkipLink.tsx'
import { Sidebar } from '@/layouts/Sidebar.tsx'
import { Topbar } from '@/layouts/Topbar.tsx'
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary.tsx'

export function AppShell() {
  const { pathname } = useLocation()
  const dashboard = /^\/(?:live\/)?dashboard\/?$/.test(pathname)
  // ── Mobile drawer state ──────────────────────────────────────────────────
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // ── Desktop collapsed state — persisted across sessions ─────────────────
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sidebar-collapsed') === 'true'
    } catch {
      // localStorage unavailable (e.g. private browsing or SSR)
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('sidebar-collapsed', String(sidebarCollapsed))
    } catch {
      // Ignore write failures silently
    }
  }, [sidebarCollapsed])

  return (
    /*
      Root: flex row, full viewport height, overflow-hidden to contain
      independently-scrolling columns. `relative` anchors the SkipLink.
    */
    <div className="relative flex h-dvh overflow-hidden bg-canvas text-ink">
      <SkipLink />

      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {/*
        Main column: `min-w-0` prevents flex children from overflowing when
        content is wider than the available space (e.g. wide data tables).
        `flex-1` fills the remaining width beside the sidebar.
      */}
      <div inert={sidebarOpen || undefined} className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar onMenuClick={() => setSidebarOpen(true)} menuOpen={sidebarOpen} />

        <main
          id="main"
          tabIndex={-1}
          className={dashboard ? 'flex-1 overflow-y-auto px-6 py-8 outline-none' : 'min-w-0 flex-1 overflow-y-auto px-4 py-6 outline-none sm:px-6 sm:py-8'}
        >
          <RouteErrorBoundary><Outlet /></RouteErrorBoundary>
        </main>
      </div>
    </div>
  )
}
