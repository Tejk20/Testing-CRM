import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { DemoWorkflowNotice } from '@/features/sales/workflow/DemoWorkflowNotice.tsx'
import { workflowAccess } from '@/features/sales/workflow/model.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { AccountsVerificationWorkspace } from './AccountsVerificationWorkspace.tsx'
import { invoiceAccess } from './invoices/model.ts'
import { InvoicesWorkspace } from './invoices/InvoicesWorkspace.tsx'
import { ReceivablesWorkspace } from './ReceivablesWorkspace.tsx'
import { WorkspaceNav } from '@/components/ui/WorkspaceNav.tsx'
import { EmbeddedEmailPanel } from '@/features/automation/EmbeddedEmailPanel.tsx'
import { ActionCenter } from '@/features/automation/ActionCenter.tsx'

export function AccountsQueuePage() {
  const { identity } = useLiveSession()
  const [params] = useSearchParams()
  useEffect(() => { if (!params.get('payment')) document.getElementById('main')?.scrollTo(0, 0) }, [params])
  if (!identity) return null
  const payments = workflowAccess(identity).accounts
  const invoices = invoiceAccess(identity).read
  const requested = params.get('view')
  const view = requested === 'invoices' || requested === 'receivables' || requested === 'payments' ? requested : payments ? 'payments' : 'invoices'
  return <PageFrame workspace title="Accounts workspace" description="Review submitted payments, prepare invoice documents and track receivables." width="full" showStageNote={false} eyebrow={<><span>{identity.organization.name}</span><Badge tone="attention">Demo workflow</Badge></>}>
    {payments || invoices ? <div className="space-y-6"><DemoWorkflowNotice />
      <EmbeddedEmailPanel />
      <ActionCenter collapsible section="accounts" />
      <WorkspaceNav label="Accounts sections" items={([{ id: 'payments', label: 'Payment reviews', allowed: payments }, { id: 'invoices', label: 'Invoices', allowed: invoices }, { id: 'receivables', label: 'Receivables & history', allowed: invoices && payments }] as const).filter((item) => item.allowed).map((item) => ({ to: '/live/finance?view=' + item.id, label: item.label, active: view === item.id }))} />
      {view === 'payments' ? <AccountsVerificationWorkspace key={params.toString()} /> : view === 'invoices' ? <InvoicesWorkspace key={params.toString()} /> : <ReceivablesWorkspace key={params.toString()} />}
    </div> : <DataState kind="empty" title="Accounts access restricted" description="Invoice or payment read permission is required." />}
  </PageFrame>
}
