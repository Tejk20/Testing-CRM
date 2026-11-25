import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SelectField, TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { djangoErrorMessage, type DjangoPage } from '@/lib/api/django.ts'
import { ApiError, toServiceError } from '@/lib/api/errors.ts'
import { recordFields, recordValues, validateRecord } from './fields.ts'
import { createRecordMutation, RecordWriteUncertainError } from './mutation.ts'
import { CustomerPicker } from './CustomerPicker.tsx'
import { createRecordsService, leadStatuses, type BusinessRecord, type ResourceKind } from './service.ts'
import { filterProspectPage } from '@/features/sales/prospects/selectors.ts'
import { ActionCenter } from '@/features/automation/ActionCenter.tsx'
import { EmbeddedEmailPanel } from '@/features/automation/EmbeddedEmailPanel.tsx'
import { MarketingPreparationLink } from '@/features/automation/MarketingPreparationLink.tsx'

type RecordsService = ReturnType<typeof createRecordsService>
export function RecordEditor({ kind, record, service, customerLinkMode = 'edit', onSaved, onCancel }: {
  kind: ResourceKind; record?: BusinessRecord; service: RecordsService; customerLinkMode?: 'edit' | 'booking'; onSaved: () => void; onCancel: () => void
}) {
  const { identity } = useLiveSession()
  const canChooseCustomer = !!identity && hasPermission(identity, 'customers', 'read')
  const [mutation] = useState(() => createRecordMutation(kind, service, record))
  const form = usePreviewForm({
    initialValues: recordValues(kind, record), validate: (values) => validateRecord(kind, values),
    submit: mutation.submit,
    onSuccess: onSaved, getErrorMessage: (cause) => cause instanceof RecordWriteUncertainError ? cause.message : djangoErrorMessage(cause),
  })
  return <SectionCard appearance="section" title={(record ? 'Edit ' : 'New ') + (kind === 'customers' ? 'customer' : 'prospect')} description="Changes are saved to your organization in Django.">
    <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
      <fieldset disabled={form.pending} className="space-y-4">
        <legend className="sr-only">Record details</legend>
        {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
        {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
        {mutation.isUncertain() && <p role="status" className="text-sm leading-6 text-muted">Check the record list before opening another creation form. Editing these fields does not unlock a second save; no server idempotency guarantee is available.</p>}
        <div className="grid gap-4 sm:grid-cols-2">{recordFields(kind).map((field) => {
          const props = { id: 'record-' + field.name, name: field.name, label: field.label, required: field.required,
            value: form.values[field.name] ?? '', error: form.errors[field.name] }
          const onChange = (value: string) => form.setValue(field.name, value)
          return <div key={field.name} className={field.type === 'textarea' ? 'sm:col-span-2' : ''}>
            {field.type === 'textarea' ? <TextAreaField {...props} onChange={(event) => onChange(event.target.value)} />
              : field.type === 'status' ? <SelectField {...props} onChange={(event) => onChange(event.target.value)}>{leadStatuses.map((status) => <option key={status} value={status}>{status}</option>)}</SelectField>
              : <TextField {...props} type={field.type ?? 'text'} step={field.type === 'number' ? '0.01' : undefined} maxLength={field.maxLength} onChange={(event) => onChange(event.target.value)} />}
          </div>
        })}</div>
        {kind === 'leads' && <div className="space-y-4">
          {customerLinkMode === 'booking' ? <p className="text-sm text-muted">Customer relationships are preserved here. Confirm a booking, then use Create/link customer on its prospect page.</p> : canChooseCustomer ? <CustomerPicker id="record-customer" value={form.values.customer ?? ''} error={form.errors.customer} onChange={(customer) => form.setValue('customer', customer?.id ?? '')} /> : <p className="text-sm text-muted">Customer read access is unavailable. Any existing customer link will be preserved.</p>}
          <SelectField id="record-assigned" name="assigned_to" label="Assigned to" value={form.values.assigned_to ?? ''} error={form.errors.assigned_to} onChange={(event) => form.setValue('assigned_to', event.target.value)}><option value="">Unassigned</option><option value={identity?.user.id}>Me · {identity?.user.full_name || identity?.user.email}</option>{record && 'assigned_to' in record && record.assigned_to && record.assigned_to !== identity?.user.id && <option value={record.assigned_to}>Existing assignee · {record.assigned_to}</option>}</SelectField>
          <p className="text-xs leading-5 text-muted">You can assign to yourself, clear assignment or retain the existing assignee. Other employees require an organization-user API. Django validates all relationships. No reporting currency is provided for prospect estimates.</p>
        </div>}
        <div className="flex flex-wrap items-center gap-4"><div className="min-w-40"><SubmitButton pending={form.pending} disabled={mutation.isUncertain()} pendingLabel="Saving…">Save {kind === 'customers' ? 'customer' : 'prospect'}</SubmitButton></div><button type="button" onClick={onCancel} className="text-sm underline underline-offset-4">Cancel</button></div>
      </fieldset>
    </form>
  </SectionCard>
}

export function RecordsPage({ kind, customerBase = '/live/crm', customerLinkMode = 'edit' }: { kind: ResourceKind; customerBase?: string; customerLinkMode?: 'edit' | 'booking' }) {
  const { session, identity } = useLiveSession()
  const service = useMemo(() => createRecordsService(session.client, kind), [session, kind])
  const [page, setPage] = useState(1)
  const [params, setParams] = useSearchParams()
  const requestedStatus = params.get('status') ?? ''
  const filter = kind === 'leads' && leadStatuses.some((status) => status === requestedStatus) ? requestedStatus : ''
  function setFilter(status: string) {
    const next = new URLSearchParams(params)
    if (status) next.set('status', status); else next.delete('status')
    setParams(next, { replace: true })
  }
  const [attempt, setAttempt] = useState(0)
  const [snapshot, setSnapshot] = useState<{ key: string; data?: DjangoPage<BusinessRecord>; error?: unknown } | null>(null)
  const [editor, setEditor] = useState<BusinessRecord | 'new' | null>(null)
  const [notice, setNotice] = useState(false)
  const [search, setSearch] = useState('')
  const key = JSON.stringify([identity?.user.id, identity?.organization.id, identity?.permissions, kind, page, filter, attempt])
  const canRead = !!identity && hasPermission(identity, kind, 'read')
  const canCreate = !!identity && hasPermission(identity, kind, 'create')
  const canEdit = !!identity && hasPermission(identity, kind, 'update')
  useEffect(() => {
    if (!canRead) return
    const controller = new AbortController()
    service.list(page, filter, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setSnapshot({ key, data }) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, error }) })
    return () => controller.abort()
  }, [service, canRead, page, filter, key])
  const current = snapshot?.key === key ? snapshot : null
  const data = current?.data
  const columns: TableColumn<BusinessRecord>[] = [
    { id: 'name', label: kind === 'leads' ? 'Name / identifier' : 'Name', render: (row) => <div><Link to={(kind === 'customers' ? customerBase : '/live/sales/prospects') + '/' + encodeURIComponent(row.id)} className="rounded-sm font-medium underline underline-offset-4">{row.name}</Link>{kind === 'leads' && <p className="mt-1 text-xs text-muted">{row.id}</p>}</div> },
    { id: 'email', label: 'Email', render: (row) => row.email || '—' },
    { id: 'phone', label: 'Phone', render: (row) => row.phone || '—' },
    ...(kind === 'customers'
      ? [{ id: 'company', label: 'Company', render: (row: BusinessRecord) => 'company_name' in row ? row.company_name || '—' : '—' }]
      : [{ id: 'status', label: 'Status', render: (row: BusinessRecord) => 'status' in row ? <Badge>{row.status}</Badge> : '—' },
        { id: 'value', label: 'Estimated value', render: (row: BusinessRecord) => 'estimated_value' in row ? row.estimated_value : '—' }]),
    ...(canEdit ? [{ id: 'actions', label: 'Actions', render: (row: BusinessRecord) => <button type="button" onClick={() => { setEditor(row); setNotice(false) }} className="font-medium underline underline-offset-4" aria-label={'Edit ' + row.name}>Edit</button> }] : []),
  ]
  function saved() { setEditor(null); setNotice(true); setAttempt((value) => value + 1) }
  const rows = kind === 'leads' ? filterProspectPage(data?.results ?? [], search) : data?.results ?? []
  return <PageFrame workspace title={editor ? (editor === 'new' ? 'Create ' : 'Edit ') + (kind === 'customers' ? 'customer' : 'prospect') : kind === 'customers' ? 'Customers' : 'Prospect Master'} description={kind === 'customers' ? 'Customer records for your connected organization.' : 'Live prospect records from Django. Calls and financial workflows are separately labelled browser demos.'} width="full" showStageNote={false} eyebrow={<><span>{identity?.organization.name}</span><Badge>Live API</Badge></>} action={canCreate && !editor && <button type="button" onClick={() => { setEditor('new'); setNotice(false) }} className="min-h-11 rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand">Add {kind === 'customers' ? 'customer' : 'prospect'}</button>}>
    <div className="space-y-5">
      {notice && <FormNotice focusOnMount>Record saved to your organization.</FormNotice>}
      {canRead && !editor && <MarketingPreparationLink />}
      {canRead && !editor && <EmbeddedEmailPanel />}
      {kind === 'customers' && canRead && !editor && <ActionCenter collapsible section="customers" />}
      {editor && (editor === 'new' ? canCreate : canEdit) && <RecordEditor key={editor === 'new' ? 'new' : editor.id} kind={kind} customerLinkMode={customerLinkMode} record={editor === 'new' ? undefined : editor} service={service} onSaved={saved} onCancel={() => { setEditor(null); setAttempt((value) => value + 1) }} />}
      {!editor && <div className="space-y-5"><div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px]">
        {kind === 'leads' && <TextField id="prospect-search" name="search" label="Search this prospect page" type="search" placeholder="Name, ID, email, phone or source" value={search} onChange={(event) => setSearch(event.target.value)} hint="Search applies to the currently loaded page. Status filtering is server-side; use Previous/Next to inspect other pages." />}
        {kind === 'leads' ? <div className="min-w-44"><SelectField id="lead-status-filter" name="status" label="Status filter" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1) }}><option value="">All statuses</option>{leadStatuses.map((status) => <option key={status} value={status}>{status}</option>)}</SelectField></div> : <p className="text-sm text-muted">{data ? data.count + ' customer records' : 'Organization customer list'}</p>}
      </div>
      {!canRead ? <DataState kind="empty" title="Access unavailable" description="Your current role does not have permission to read these records." />
        : !current ? <DataState kind="loading" title="Loading records" description="Requesting records from Django." />
          : current.error ? <DataState kind="error" title="Records unavailable" description={djangoErrorMessage(current.error)} onRetry={toServiceError(current.error).retryable ? () => setAttempt((value) => value + 1) : undefined} />
            : rows.length ? <DataTable caption={(kind === 'customers' ? 'Customer' : 'Prospect') + ' records for ' + identity?.organization.name} rows={rows} columns={columns} rowKey={(row) => row.id} />
              : <DataState kind="empty" title="No records found" description="No records are available for this page and selection." />}
      {canRead && data && <div className="flex flex-wrap items-center justify-between gap-4 text-sm"><span>Page {page} · {data.count} records</span><div className="flex gap-3"><button type="button" disabled={!data.previous} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded-md border border-line px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={!data.next} onClick={() => setPage((value) => value + 1)} className="rounded-md border border-line px-3 py-2 disabled:opacity-40">Next</button></div></div>}
      {current?.error instanceof ApiError && current.error.status === 403 && <p className="text-xs text-muted">The backend checks your active membership, role and CRM license for every request.</p>}
      </div>}
    </div>
  </PageFrame>
}
