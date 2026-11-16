import { Outlet } from 'react-router'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { workflowAccess } from './workflow/model.ts'
import { JourneyProvider } from './prospects/JourneyContext.tsx'
import { Suspense } from 'react'
import { DataState } from '@/components/ui/DataState.tsx'
import { WorkspaceNav } from '@/components/ui/WorkspaceNav.tsx'

export function SalesLayout() {
  const { identity } = useLiveSession()
  if (!identity) return null
  const links = [{ to: '/live/sales', label: 'Overview', allowed: true }, { to: '/live/sales/prospects', label: 'Prospect Master', allowed: hasPermission(identity, 'leads', 'read') }, { to: '/live/sales/bookings', label: 'Bookings', allowed: workflowAccess(identity).sales }, { to: '/live/sales/customers', label: 'Customers', allowed: hasPermission(identity, 'customers', 'read') }]
  return <JourneyProvider><div className="workspace-page space-y-8"><WorkspaceNav label="Sales sections" items={links.filter((link) => link.allowed).map((link) => ({ ...link, end: link.to === '/live/sales' }))} /><Suspense fallback={<DataState kind="loading" title="Loading Sales screen" description="Preparing the selected workspace." />}><Outlet /></Suspense></div></JourneyProvider>
}
