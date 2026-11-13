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
import { recordFields, recordMutationValues, recordValues, validateRecord } from './fields.ts'
import { CustomerPicker } from './CustomerPicker.tsx'
import { createRecordsService, leadStatuses, type BusinessRecord, type ResourceKind } from './service.ts'

type RecordsService = ReturnType<typeof createRecordsService>
export function RecordEditor({ kind, record, service, onSaved, onCancel }: {
  kind: ResourceKind; record?: BusinessRecord; service: RecordsService; onSaved: () => void; onCancel: () => void
}) {
  const { identity } = useLiveSession()
  const canChooseCustomer = !!identity && hasPermission(identity, 'customers', 'read')
  const form = usePreviewForm({
    initialValues: recordValues(kind, record), validate: (values) => validateRecord(kind, values),
    submit: (values, options) => record ? service.update(record.id, recordMutationValues(kind, values, record), options) : service.create(values, options),
    onSuccess: onSaved, getErrorMessage: djangoErrorMessage,
  })
  return <SectionCard title={(record ? 'Edit ' : 'New ') + (kind === 'customers' ? 'customer' : 'lead')} description="Changes are saved to your organization in Django.">
    <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
      <fieldset disabled={form.pending} className="space-y-4">
        <legend className="sr-only">Record details</legend>
        {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
        {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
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
          {canChooseCustomer ? <CustomerPicker id="record-customer" value={form.values.customer ?? ''} error={form.errors.customer} onChange={(customer) => form.setValue('customer', customer?.id ?? '')} /> : <p className="text-sm text-muted">Customer read access is unavailable. Any existing customer link will be preserved.</p>}
          <SelectField id="record-assigned" name="assigned_to" label="Assigned to" value={form.values.assigned_to ?? ''} error={form.errors.assigned_to} onChange={(event) => form.setValue('assigned_to', event.target.value)}><option value="">Unassigned</option><option value={identity?.user.id}>Me · {identity?.user.full_name || identity?.user.email}</option>{record && 'assigned_to' in record && record.assigned_to && record.assigned_to !== identity?.user.id && <option value={record.assigned_to}>Existing assignee · {record.assigned_to}</option>}</SelectField>
          <p className="text-xs leading-5 text-muted">You can assign to yourself, clear assignment or retain the existing assignee. Other employees require an organization-user API. Django validates all relationships. No reporting currency is provided for lead estimates.</p>
        </div>}
        <div className="flex flex-wrap items-center gap-4"><div className="min-w-40"><SubmitButton pending={form.pending} pendingLabel="Saving…">Save {kind === 'customers' ? 'customer' : 'lead'}</SubmitButton></div><button type="button" onClick={onCancel} className="text-sm underline underline-offset-4">Cancel</button></div>
      </fieldset>
    </form>
  </SectionCard>
}

export function RecordsPage({ kind }: { kind: ResourceKind }) {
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
    { id: 'name', label: 'Name', render: (row) => kind === 'customers' ? <Link to={'/live/crm/' + encodeURIComponent(row.id)} className="rounded-sm font-medium underline underline-offset-4">{row.name}</Link> : row.name },
    { id: 'email', label: 'Email', render: (row) => row.email || '—' },
    { id: 'phone', label: 'Phone', render: (row) => row.phone || '—' },
    ...(kind === 'customers'
      ? [{ id: 'company', label: 'Company', render: (row: BusinessRecord) => 'company_name' in row ? row.company_name || '—' : '—' }]
      : [{ id: 'status', label: 'Status', render: (row: BusinessRecord) => 'status' in row ? row.status : '—' },
        { id: 'value', label: 'Estimated value', render: (row: BusinessRecord) => 'estimated_value' in row ? row.estimated_value : '—' }]),
    ...(canEdit ? [{ id: 'actions', label: 'Actions', render: (row: BusinessRecord) => <button type="button" onClick={() => { setEditor(row); setNotice(false) }} className="font-medium underline underline-offset-4" aria-label={'Edit ' + row.name}>Edit</button> }] : []),
  ]
  function saved() { setEditor(null); setNotice(true); setAttempt((value) => value + 1) }
  return <PageFrame title={kind === 'customers' ? 'Customers' : 'Leads'} description={kind === 'customers' ? 'Customer records for your connected organization.' : 'Lead records and status from the connected backend. Orders, targets and deals are not connected.'} width="full" showStageNote={false} eyebrow={<><span>{identity?.organization.name}</span><Badge>Live API</Badge></>}>
    <div className="space-y-5">
      {notice && <FormNotice focusOnMount>Record saved to your organization.</FormNotice>}
      {editor && (editor === 'new' ? canCreate : canEdit) && <RecordEditor key={editor === 'new' ? 'new' : editor.id} kind={kind} record={editor === 'new' ? undefined : editor} service={service} onSaved={saved} onCancel={() => setEditor(null)} />}
      <div className="flex flex-wrap items-end justify-between gap-4">
        {kind === 'leads' ? <div className="min-w-44"><SelectField id="lead-status-filter" name="status" label="Status filter" value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1) }}><option value="">All statuses</option>{leadStatuses.map((status) => <option key={status} value={status}>{status}</option>)}</SelectField></div> : <p className="text-sm text-muted">{data ? data.count + ' customer records' : 'Organization customer list'}</p>}
        {canCreate && !editor && <button type="button" onClick={() => { setEditor('new'); setNotice(false) }} className="rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-paper">New {kind === 'customers' ? 'customer' : 'lead'}</button>}
      </div>
      {!canRead ? <DataState kind="empty" title="Access unavailable" description="Your current role does not have permission to read these records." />
        : !current ? <DataState kind="loading" title="Loading records" description="Requesting records from Django." />
          : current.error ? <DataState kind="error" title="Records unavailable" description={djangoErrorMessage(current.error)} onRetry={toServiceError(current.error).retryable ? () => setAttempt((value) => value + 1) : undefined} />
            : data?.results.length ? <DataTable caption={(kind === 'customers' ? 'Customer' : 'Lead') + ' records for ' + identity?.organization.name} rows={data.results} columns={columns} rowKey={(row) => row.id} />
              : <DataState kind="empty" title="No records found" description="No records are available for this page and selection." />}
      {canRead && data && <div className="flex flex-wrap items-center justify-between gap-4 text-sm"><span>Page {page} · {data.count} records</span><div className="flex gap-3"><button type="button" disabled={!data.previous} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded-md border border-line px-3 py-2 disabled:opacity-40">Previous</button><button type="button" disabled={!data.next} onClick={() => setPage((value) => value + 1)} className="rounded-md border border-line px-3 py-2 disabled:opacity-40">Next</button></div></div>}
      {current?.error instanceof ApiError && current.error.status === 403 && <p className="text-xs text-muted">The backend checks your active membership, role and CRM license for every request.</p>}
    </div>
  </PageFrame>
}
