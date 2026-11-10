import { Link, useSearchParams } from 'react-router'
import { useEffect } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { RecordsPage } from '@/features/records/RecordsPage.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { LiveSalesRecords } from './LiveSalesRecords.tsx'
import { SalesWorkflow } from './SalesWorkflow.tsx'

export function SalesWorkspacePage() {
  const { identity } = useLiveSession()
  const [params] = useSearchParams()
  useEffect(() => { if (!params.get('booking')) document.getElementById('main')?.scrollTo(0, 0) }, [params])
  if (!identity) return null
  return (
    <PageFrame title="Sales workspace" description="Manage live CRM records and use the local demo for bookings, receipts and the Accounts handoff." width="full" showStageNote={false}
      eyebrow={<><span>{identity.organization.name}</span><span aria-hidden="true">/</span><span>Sales</span></>}>
      <div className="space-y-6"><LiveSalesRecords /><SalesWorkflow key={params.toString()} /></div>
    </PageFrame>
  )
}

export function SalesLeadsPage() {
  return (
    <div className="space-y-5">
      <Link to="/live/sales" className="inline-flex min-h-10 items-center gap-2 rounded-sm text-sm font-medium underline underline-offset-4"><ArrowLeft size={15} aria-hidden="true" />Back to Sales workspace</Link>
      <RecordsPage kind="leads" />
    </div>
  )
}
