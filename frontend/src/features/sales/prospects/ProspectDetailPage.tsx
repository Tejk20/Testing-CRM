import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { DataState } from '@/components/ui/DataState.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { RecordEditor } from '@/features/records/RecordsPage.tsx'
import { useDemoSales } from '../workflow/context.ts'
import { bookingReference, workflowAccess } from '../workflow/model.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { useProspect } from './useProspect.ts'
import { ProspectInteractions } from './Interactions.tsx'
import { EmbeddedEmailPanel } from '@/features/automation/EmbeddedEmailPanel.tsx'

export function ProspectDetailPage() {
  const { prospectId = '' } = useParams(), { identity } = useLiveSession(), { data: workflow, error: workflowError, store } = useDemoSales()
  const { data, error, retry, allowed, service } = useProspect(prospectId)
  const [editing, setEditing] = useState(false)
  return <PageFrame title="Prospect details" description="Live prospect identity and browser-demo follow-up/booking history." showStageNote={false} width="full">
    <div className="space-y-5"><Link to="/live/sales/prospects" className="inline-flex min-h-11 items-center rounded-sm text-sm underline">Back to Prospect Master</Link>
      {!allowed ? <DataState kind="empty" title="Prospect access restricted" description="Prospect-read permission is required." /> : error ? <DataState kind="error" title="Prospect unavailable" description={djangoErrorMessage(error)} onRetry={retry} /> : !data ? <DataState kind="loading" title="Loading prospect" description="Retrieving the actual Django record." /> : <>
        {editing ? <RecordEditor kind="leads" customerLinkMode="booking" record={data} service={service} onSaved={() => { setEditing(false); retry() }} onCancel={() => { setEditing(false); retry() }} /> : <SectionCard appearance="section" title={data.name} action={<Badge tone="positive">LIVE</Badge>}><div className="space-y-4"><dl className="grid gap-4 text-sm sm:grid-cols-2">{[['Prospect ID', data.id], ['Email', data.email], ['Phone', data.phone], ['Inquiry source', data.source], ['Status', data.status], ['Assigned salesperson ID', data.assigned_to], ['Created', data.created_at], ['Updated', data.updated_at]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 break-words">{value || 'Not provided'}</dd></div>)}</dl><p className="text-xs leading-5 text-muted">Company, service interest and prospect notes are not fields in the current API. Record context in the separately labelled interaction history. Employee choices beyond Me/Unassigned require a directory API.</p><div className="flex flex-wrap gap-5">{identity && hasPermission(identity, 'leads', 'update') && <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-sm text-sm font-medium underline">Edit prospect</button>}{data.customer && identity && hasPermission(identity, 'customers', 'read') && <Link to={'/live/sales/customers/' + data.customer} className="inline-flex min-h-11 items-center rounded-sm text-sm underline">Open linked live customer</Link>}{identity && workflowAccess(identity).create && <Link to={'/live/sales/bookings/new?prospect=' + encodeURIComponent(data.id)} className="inline-flex min-h-11 items-center rounded-md bg-forest px-4 text-sm font-medium text-on-brand">Create booking</Link>}</div></div></SectionCard>}
        {!editing && <EmbeddedEmailPanel context={{ recordId: data.id, name: data.name, templateKey: 'prospect_followup_v1' }} />}
        {!editing && <ProspectInteractions key={data.id} prospectId={data.id} />}
        {!editing && identity && workflowAccess(identity).sales && <SectionCard appearance="section" title="Prospect bookings" action={<Badge tone="attention">DEMO</Badge>}>
          {workflowError || !workflow ? <DataState kind={workflowError ? 'error' : 'loading'} title="Local bookings unavailable" description={workflowError ?? 'Reading this organization’s browser-demo records.'} onRetry={workflowError ? store.reload : undefined} /> : <>
            <ul className="space-y-3">{workflow.bookings.filter((booking) => booking.prospectId === data.id).map((booking) => <li key={booking.id} className="flex flex-wrap items-center justify-between gap-3 text-sm"><Link to={'/live/sales/bookings?booking=' + encodeURIComponent(booking.id)} className="rounded-sm underline">{bookingReference(booking)} · {booking.title}</Link>{workflowAccess(identity).record && hasPermission(identity, 'leads', 'update') && hasPermission(identity, 'customers', 'read') && <Link to={'/live/sales/prospects/' + data.id + '/convert?booking=' + encodeURIComponent(booking.id)} className="inline-flex min-h-11 items-center rounded-sm underline">{booking.customerId ? 'Review customer link' : 'Create/link customer'}</Link>}</li>)}</ul>
            {!workflow.bookings.some((booking) => booking.prospectId === data.id) && <p className="text-sm text-muted">No confirmed browser-demo bookings for this prospect.</p>}
          </>}
        </SectionCard>}
      </>}
    </div>
  </PageFrame>
}
