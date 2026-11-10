import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { DemoWorkflowNotice } from '@/features/sales/workflow/DemoWorkflowNotice.tsx'
import { workflowAccess } from '@/features/sales/workflow/model.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { AccountsVerificationWorkspace } from './AccountsVerificationWorkspace.tsx'

export function AccountsQueuePage() {
  const { identity } = useLiveSession()
  const [params] = useSearchParams()
  useEffect(() => { if (!params.get('payment')) document.getElementById('main')?.scrollTo(0, 0) }, [params])
  if (!identity) return null
  return <PageFrame title="Accounts verification" description="Review Sales submissions, record decisions and follow each receipt’s history." width="full" showStageNote={false} eyebrow={<><span>{identity.organization.name}</span><Badge tone="attention">Demo workflow</Badge></>}>
    {workflowAccess(identity).accounts ? <div className="space-y-5"><DemoWorkflowNotice /><AccountsVerificationWorkspace key={params.toString()} /></div>
      : <DataState kind="empty" title="Payment access restricted" description="Your role does not include permission to read payment records." />}
  </PageFrame>
}
