import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { DemoWorkflowNotice } from '@/features/sales/workflow/DemoWorkflowNotice.tsx'
import { PendingAccountsQueue } from '@/features/sales/workflow/PendingAccountsQueue.tsx'
import { workflowAccess } from '@/features/sales/workflow/model.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

export function AccountsQueuePage() {
  const { identity } = useLiveSession()
  useEffect(() => { document.getElementById('main')?.scrollTo(0, 0) }, [])
  if (!identity) return null
  return <PageFrame title="Accounts queue" description="Review the payments handed off from the local Sales demo." width="full" showStageNote={false} eyebrow={<><span>{identity.organization.name}</span><Badge tone="attention">Demo workflow</Badge></>}>
    {workflowAccess(identity).accounts ? <div className="space-y-5"><DemoWorkflowNotice /><PendingAccountsQueue /></div>
      : <DataState kind="empty" title="Payment access restricted" description="Your role does not include permission to read payment records." />}
  </PageFrame>
}
import { useEffect } from 'react'
