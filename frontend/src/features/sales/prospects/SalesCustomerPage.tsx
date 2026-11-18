import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CustomerDetailPage } from '@/features/records/CustomerDetailPage.tsx'
import type { Customer, Lead } from '@/features/records/service.ts'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { useDemoSales } from '../workflow/context.ts'
import { workflowAccess } from '../workflow/model.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { useJourney } from './context.ts'
import { prospectInteractions } from './journey.ts'
import { readCatalog } from './services.ts'
import { InteractionList } from './Interactions.tsx'
import { customerTransactions } from './selectors.ts'
import { CustomerTransactionHistory } from './CustomerTransactions.tsx'
import { DemoWorkflowError } from '../workflow/store.ts'
import { WorkspaceNav } from '@/components/ui/WorkspaceNav.tsx'

export function CustomerHistory({ customer }: { customer: Customer }) {
  const [params] = useSearchParams()
  const { identity, session } = useLiveSession(), { data, error: financialError, store: financialStore } = useDemoSales(), journey = useJourney()
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([identity?.user.id, identity?.organization.id, identity?.permissions, customer.id, attempt])
  const allowed = !!identity && hasPermission(identity, 'leads', 'read')
  const [snapshot, setSnapshot] = useState<{ key: string; rows?: Lead[]; error?: unknown } | null>(null)
  useEffect(() => { if (!allowed) return; const controller = new AbortController(); readCatalog(session.client, 'leads', { signal: controller.signal }).then((rows) => { if (!controller.signal.aborted) setSnapshot({ key, rows: rows.filter((row) => row.customer === customer.id) }) }).catch((error: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, error }) }); return () => controller.abort() }, [allowed, session, customer.id, key])
  const current = snapshot?.key === key ? snapshot : null
  const transactions = customerTransactions(data, identity, customer.id)
  const interactions = journey.data && current?.rows ? current.rows.flatMap((row) => prospectInteractions(journey.data!, row.id)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : []
  const links = journey.data?.links.filter((link) => link.customerId === customer.id && current?.rows?.some((row) => row.id === link.prospectId)) ?? []
  const views = [{ id: 'relationships', label: 'Relationships', allowed: true }, { id: 'transactions', label: 'Bookings & payments', allowed: !!identity && workflowAccess(identity).sales }, { id: 'activity', label: 'Activity & notes', allowed }].filter((view) => view.allowed)
  const view = views.find((item) => item.id === params.get('tab'))?.id ?? 'relationships'
  return <div className="space-y-6">
    <WorkspaceNav label="Customer views" items={views.map((item) => ({ label: item.label, to: '?tab=' + item.id, active: view === item.id }))} />
    {view === 'relationships' && <SectionCard appearance="section" title="Linked prospects" description="Live customer relationships from Django. No backend conversion history is available." action={<Badge tone="positive">LIVE</Badge>}>
      {!allowed ? <p className="text-sm text-muted">Prospect-read access is required.</p> : current?.error ? <DataState kind="error" title="Linked prospects unavailable" description={current.error instanceof DemoWorkflowError ? current.error.message : djangoErrorMessage(current.error)} onRetry={() => setAttempt((value) => value + 1)} /> : !current ? <DataState kind="loading" title="Loading customer relationships" description="Checking supported paginated prospect records." /> : current.rows?.length ? <ul className="space-y-3">{current.rows.map((row) => <li key={row.id}><Link className="inline-flex min-h-11 items-center rounded-sm text-sm underline" to={'/live/sales/prospects/' + row.id}>{row.name} · {row.status}</Link></li>)}</ul> : <p className="text-sm text-muted">No live prospects linked to this customer.</p>}
    </SectionCard>}
    {view === 'transactions' && identity && workflowAccess(identity).sales && <SectionCard appearance="section" title="Bookings and transactions" description="Browser-only records matched by exact customer ID, never by name. Not a live ledger or invoice receivables." action={<Badge tone="attention">DEMO</Badge>}>
      <div className="space-y-5">{!!links.length && <section className="space-y-2 text-sm" aria-label="Browser customer-link confirmations"><h3 className="font-semibold">Browser link confirmations</h3>{links.map((link) => <p key={link.bookingId} className="break-words">Prospect {link.prospectId} · Booking {link.bookingId} · {new Date(link.at).toLocaleString('en-IN')} · {link.by.name || link.by.id}</p>)}</section>}{!transactions ? <DataState kind={financialError ? 'error' : 'loading'} title="Local financial data unavailable" description={financialError ?? 'No zero balance is substituted while local records load.'} onRetry={financialError ? financialStore.reload : undefined} /> : <CustomerTransactionHistory transactions={transactions} />}
      </div>
    </SectionCard>}
    {view === 'activity' && allowed && <SectionCard appearance="section" title="Interaction and notes history" description="Local notes for the live-linked prospects above; not synchronized across employees." action={<Badge tone="attention">DEMO</Badge>}>{journey.error ? <DataState kind="error" title="History unavailable" description={journey.error} onRetry={journey.store.reload} /> : current?.error ? <p className="text-sm text-muted">The live prospect relationships could not be checked. Retry from the Relationships view before inspecting local history.</p> : !current || !journey.data ? <DataState kind="loading" title="Loading linked interaction history" description="Waiting for the live relationships and local notes." /> : <InteractionList rows={interactions} />}</SectionCard>}
  </div>
}
export function SalesCustomerPage() { return <CustomerDetailPage backTo="/live/sales/customers" renderRelated={(customer) => <CustomerHistory key={customer.id} customer={customer} />} /> }
