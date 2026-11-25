import { Link, useSearchParams } from 'react-router'
import { useEffect } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { RecordsPage } from '@/features/records/RecordsPage.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { LiveSalesRecords } from './LiveSalesRecords.tsx'
import { SalesWorkflow } from './SalesWorkflow.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { useJourney } from '../prospects/context.ts'
import { followUpTotals } from '../prospects/journey.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { workflowAccess } from '../workflow/model.ts'
import { EmbeddedEmailPanel } from '@/features/automation/EmbeddedEmailPanel.tsx'
import { MarketingPreparationLink } from '@/features/automation/MarketingPreparationLink.tsx'
import { ActionCenter } from '@/features/automation/ActionCenter.tsx'

export function SalesWorkspacePage() {
  const { identity } = useLiveSession()
  const [params] = useSearchParams()
  const journey = useJourney()
  const followUps = followUpTotals(journey.data, identity)
  useEffect(() => { if (!params.get('booking')) document.getElementById('main')?.scrollTo(0, 0) }, [params])
  if (!identity) return null
  return (
    <PageFrame title="Sales workspace" description="Manage live CRM records and use the local demo for bookings, receipts and the Accounts handoff." width="full" showStageNote={false}
      eyebrow={<><span>{identity.organization.name}</span><span aria-hidden="true">/</span><span>Sales</span></>}>
      <div className="space-y-6"><LiveSalesRecords />
        <MarketingPreparationLink />
        <EmbeddedEmailPanel />
        <ActionCenter collapsible section="sales" />
        <SectionCard disclosure={{}} title="Prospect → Follow-up → Booking → Customer → Payment" description="Live prospect/customer records and explicitly browser-local operational/financial history."><div className="flex flex-wrap gap-4 text-sm font-medium">{hasPermission(identity, 'leads', 'read') && <Link className="inline-flex min-h-11 items-center rounded-sm underline" to="/live/sales/prospects">Open Prospect Master</Link>}{workflowAccess(identity).create && <Link className="inline-flex min-h-11 items-center rounded-md bg-forest px-4 text-on-brand" to="/live/sales/bookings/new">Create booking</Link>}{workflowAccess(identity).sales && <Link className="inline-flex min-h-11 items-center rounded-sm underline" to="/live/sales/bookings">Bookings and payments</Link>}</div></SectionCard>
        {hasPermission(identity, 'leads', 'read') && <dl className="grid gap-4 sm:grid-cols-2" aria-label="Browser-demo follow-up metrics"><MetricCard label="Follow-ups due today · DEMO" value={followUps ? String(followUps.due) : '—'} description={journey.error ?? 'Latest recorded interaction per prospect in this browser; not synchronized across employees'} /><MetricCard label="Overdue follow-ups · DEMO" value={followUps ? String(followUps.overdue) : '—'} description="Browser-demo due dates only; no company-wide activity or prediction is inferred" /></dl>}
        {params.get('booking') && <SalesWorkflow key={params.toString()} />}
      </div>
    </PageFrame>
  )
}

export function SalesLeadsPage() {
  return <RecordsPage kind="leads" customerLinkMode="booking" />
}

export function SalesBookingsPage() {
  const [params] = useSearchParams()
  return <PageFrame title="Bookings and payments" description="Confirmed prospect bookings and preserved legacy records. All financial data below is browser-only." showStageNote={false} width="full"><SalesWorkflow key={params.toString()} /></PageFrame>
}
