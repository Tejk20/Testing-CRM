import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { ApiError, toServiceError } from '@/lib/api/errors.ts'
import { createRecordsService, type Customer } from './service.ts'
import { RecordEditor } from './RecordsPage.tsx'
import { EmbeddedEmailPanel } from '@/features/automation/EmbeddedEmailPanel.tsx'

export function CustomerDetailPage({ backTo = '/live/crm', renderRelated }: { backTo?: string; renderRelated?: (customer: Customer) => ReactNode } = {}) {
  const { customerId = '' } = useParams()
  const { session, identity } = useLiveSession()
  const service = useMemo(() => createRecordsService(session.client, 'customers'), [session])
  const [attempt, setAttempt] = useState(0)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const allowed = !!identity && hasPermission(identity, 'customers', 'read')
  const key = JSON.stringify([identity?.user.id, identity?.organization.id, identity?.permissions, customerId, attempt])
  const [snapshot, setSnapshot] = useState<{ key: string; data?: Customer; error?: unknown } | null>(null)
  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    service.retrieve(customerId, { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setSnapshot({ key, data }) })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, error: cause }) })
    return () => controller.abort()
  }, [service, customerId, allowed, key])
  const current = allowed && snapshot?.key === key ? snapshot : null
  const data = current?.data
  const missing = current?.error instanceof ApiError && current.error.status === 404
  return <PageFrame workspace title="Customer details" description="Live customer information for your current organization." width="full" showStageNote={false} eyebrow={<><span>{identity?.organization.name}</span><Badge>Live API</Badge></>}>
    <div className="space-y-5"><Link to={backTo} className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium underline underline-offset-4">Back to customers</Link>
      {!allowed ? <DataState kind="empty" title="Customer access restricted" description="Customer read permission is required." /> : !current ? <DataState kind="loading" title="Loading customer" description="Requesting this record from Django." /> : current.error ? <DataState kind="error" title={missing ? 'Customer unavailable' : 'Customer could not be loaded'} description={missing ? 'The record is unavailable in this organization or has been removed.' : djangoErrorMessage(current.error)} onRetry={toServiceError(current.error).retryable ? () => setAttempt((previous) => previous + 1) : undefined} /> : data && <>
        {saved && <FormNotice focusOnMount>Customer saved to Django.</FormNotice>}
        {editing && hasPermission(identity!, 'customers', 'update') ? <RecordEditor kind="customers" record={data} service={service} onSaved={() => { setEditing(false); setSaved(true); setAttempt((previous) => previous + 1) }} onCancel={() => { setEditing(false); setAttempt((previous) => previous + 1) }} /> : <SectionCard appearance="section" title={data.name} action={hasPermission(identity!, 'customers', 'update') && <button type="button" onClick={() => { setEditing(true); setSaved(false) }} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium">Edit customer</button>}>
          <dl className="grid gap-5 text-sm sm:grid-cols-2">{[['Email', data.email], ['Phone', data.phone], ['Company', data.company_name], ['GST number', data.gst_number], ['Address', data.address], ['Notes', data.notes], ['Customer ID', data.id], ['Updated', new Date(data.updated_at).toLocaleString('en-IN')]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words">{value || 'Not provided'}</dd></div>)}</dl>
        </SectionCard>}
        {!editing && <EmbeddedEmailPanel context={{ recordId: data.id, name: data.name, templateKey: 'customer_followup_v1' }} />}
        {!editing && (renderRelated ? renderRelated(data) : <SectionCard appearance="section" title="Financial history" action={<Badge tone="attention">Backend dependency</Badge>}><p className="text-sm leading-6 text-muted">Invoice, payment and receivables APIs are not available. This view does not substitute demo financial records for customer history.</p></SectionCard>)}
      </>}
    </div>
  </PageFrame>
}
