import { Link, Navigate } from 'react-router'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { LiveCeoDashboard } from '@/features/dashboard/live/LiveCeoDashboard.tsx'
import { useLiveSession } from './context.ts'
import { canAccessModule } from './moduleAccess.ts'
import { hasPermission } from './session.ts'
import { liveHome } from './navigation.ts'

export function LiveWorkspacePage() {
  const { identity } = useLiveSession()
  if (!identity) return null
  if (identity.role === 'ceo') return <LiveCeoDashboard />
  if (liveHome(identity) !== '/live/dashboard') return <Navigate to={liveHome(identity)} replace />
  return (
    <PageFrame title="Organization workspace" description="Your identity and organization are verified by the connected Django backend." width="full" showStageNote={false}>
      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title={identity.organization.name} description="Connected account">
          <dl className="space-y-3 text-sm"><div><dt className="text-xs text-muted">Name</dt><dd>{identity.user.full_name || 'Not provided'}</dd></div><div><dt className="text-xs text-muted">Email</dt><dd className="break-words">{identity.user.email}</dd></div><div><dt className="text-xs text-muted">Role</dt><dd className="capitalize">{identity.role}</dd></div></dl>
          <div className="mt-5 flex flex-wrap gap-4 text-sm font-medium">{canAccessModule(identity, '/crm') && <Link to="/live/crm" className="underline underline-offset-4">Customers</Link>}{canAccessModule(identity, '/sales') && hasPermission(identity, 'leads', 'read') && <Link to="/live/sales/leads" className="underline underline-offset-4">Leads</Link>}{canAccessModule(identity, '/finance') && hasPermission(identity, 'payments', 'read') && <Link to="/live/finance" className="underline underline-offset-4">Accounts workspace</Link>}</div>
        </SectionCard>
        <SectionCard title="Analytics integration pending" description="No CEO dashboard endpoint is registered in the current backend.">
          <p className="text-sm leading-6 text-muted">Live KPIs, workbook ingestion and analytics outputs are unavailable. Sample figures are kept in the separate SunRaj demo.</p>
          <Link to="/dashboard" className="mt-5 inline-block text-sm font-medium underline underline-offset-4">Open SunRaj demo dashboard</Link>
        </SectionCard>
      </div>
    </PageFrame>
  )
}
