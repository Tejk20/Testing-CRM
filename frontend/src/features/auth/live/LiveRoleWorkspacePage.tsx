import { Link } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { ActionCenter } from '@/features/automation/ActionCenter.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { useLiveSession } from './context.ts'
import { canAccessModule } from './moduleAccess.ts'

export function LiveRoleWorkspacePage({ kind }: { kind: 'operations' | 'administration' }) {
  const { identity } = useLiveSession()
  if (!identity) return null
  const admin = kind === 'administration'
  return <PageFrame title={admin ? 'Administration workspace' : 'Operations workspace'} description={admin ? 'Organization access and administration.' : 'Coordinate fulfilment for your organization.'} width="full" showStageNote={false} eyebrow={<><span>{identity.organization.name}</span><Badge>Connected identity</Badge></>}>
    <div className="space-y-6">
      <ActionCenter collapsible section={admin ? 'administration' : 'operations'} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <SectionCard disclosure={{ initiallyOpen: true }} title="Your organization" description="Identity and access returned by Django."><dl className="space-y-3 text-sm"><div><dt className="text-xs text-muted">Name</dt><dd>{identity.user.full_name || identity.user.email}</dd></div><div><dt className="text-xs text-muted">Business role</dt><dd className="capitalize">{identity.role}</dd></div></dl>{canAccessModule(identity, '/crm') && <Link to="/live/crm" className="mt-4 inline-flex min-h-11 items-center rounded-sm text-sm font-medium underline underline-offset-4">Open customers</Link>}</SectionCard>
        <SectionCard disclosure={{}} title={admin ? 'User administration pending' : 'Fulfilment integration pending'} action={<Badge tone="attention">Backend dependency</Badge>}><p className="text-sm leading-6 text-muted">{admin ? 'User provisioning, organization ownership, role changes and licenses need backend administration APIs. A business role does not establish organization ownership. No user-management action is simulated here.' : 'Order, booking and fulfilment APIs are not available. No operational records or completion actions are simulated here.'}</p></SectionCard>
      </div>
    </div>
  </PageFrame>
}
