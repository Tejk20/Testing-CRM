import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { SelectField, TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { CustomerPicker } from '@/features/records/CustomerPicker.tsx'
import { recordFields, validateRecord } from '@/features/records/fields.ts'
import type { Lead } from '@/features/records/service.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { DemoWorkflowError, workflowErrorMessage } from '../workflow/store.ts'
import { useDemoSales } from '../workflow/context.ts'
import { useJourney } from './context.ts'
import { createConversionService, customerPrefill } from './services.ts'
import { useProspect } from './useProspect.ts'

function ConversionForm({ prospect, bookingId, recordPayment }: { prospect: Lead; bookingId: string; recordPayment: boolean }) {
  const { session, identity } = useLiveSession(), { store: financial } = useDemoSales(), { store: journey, data, error } = useJourney()
  const [mode, setMode] = useState<'existing' | 'create'>('existing')
  const [completed, setCompleted] = useState<string | null>(null)
  const attempt = data?.attempts.find((item) => item.prospectId === prospect.id)
  const service = useMemo(() => createConversionService({ client: session.client, financial, journey, getIdentity: () => session.getSnapshot().accessStatus === 'ready' ? session.getSnapshot().identity : null }), [session, financial, journey])
  const known = prospect.customer ?? attempt?.customerId ?? ''
  const createMode = mode === 'create' && !known && !attempt
  const form = usePreviewForm({ initialValues: { ...customerPrefill(prospect), existingId: known, duplicateReview: '' } as Record<string, string>,
    validate: (values) => !createMode ? (values.existingId || known ? {} : { existingId: 'Choose an existing customer.' }) : { ...validateRecord('customers', values), ...(values.duplicateReview !== 'yes' ? { duplicateReview: 'Review existing customers before creating another.' } : {}) },
    submit: (values, options) => service.convert(prospect.id, bookingId, !createMode ? { existingId: values.existingId || known } : { customer: values }, options),
    onSuccess: (customer) => setCompleted(customer.id), getErrorMessage: (cause) => cause instanceof DemoWorkflowError ? workflowErrorMessage(cause) : djangoErrorMessage(cause) })
  if (error || !data) return <DataState kind={error ? 'error' : 'loading'} title="Conversion recovery unavailable" description={error ?? 'Loading the local recovery journal.'} onRetry={error ? journey.reload : undefined} />
  if (completed) return <FormNotice focusOnMount><p>Live customer link confirmed. The prospect and its earlier interactions were preserved; the demo booking now references that customer.</p><Link className="inline-flex min-h-11 items-center rounded-sm font-medium underline" to={'/live/sales/customers/' + completed}>Open customer</Link>{' '}<Link className="inline-flex min-h-11 items-center rounded-sm font-medium underline" to={'/live/sales/bookings?booking=' + encodeURIComponent(bookingId) + (recordPayment ? '&recordPayment=1' : '')}>{recordPayment ? 'Record payment' : 'Open booking'}</Link></FormNotice>
  return <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending} className="space-y-5"><fieldset disabled={form.pending} className="space-y-5"><legend className="sr-only">Customer linking</legend>
    {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
    {attempt && <FormNotice>Customer creation was already attempted in this browser. {attempt.customerId ? 'Resume using customer ' + attempt.customerId + '.' : 'Its outcome may be uncertain: inspect CRM and select an existing record. Do not repeat creation.'}</FormNotice>}
    <SelectField id="conversion-mode" name="mode" label="Customer action" value={createMode ? 'create' : 'existing'} onChange={(event) => setMode(event.target.value as typeof mode)}><option value="existing">Link / resume an existing customer (recommended)</option>{!known && !attempt && identity && hasPermission(identity, 'customers', 'create') && <option value="create">Prepare a new customer</option>}</SelectField>
    {!createMode ? <CustomerPicker id="conversion-existing" name="existingId" required value={form.values.existingId || known} error={form.errors.existingId} onChange={(customer) => form.setValue('existingId', customer?.id ?? '')} /> : <>
      <p className="text-sm text-muted">Available prospect contact fields are prefilled and editable. A complete bounded customer-catalog duplicate check runs before POST; creation/linking are separate operations, not an atomic conversion.</p>
      <div className="grid gap-4 sm:grid-cols-2">{recordFields('customers').map((field) => {
        const props = { id: 'convert-' + field.name, name: field.name, label: field.label, value: form.values[field.name] ?? '', error: form.errors[field.name], required: field.required }
        return field.type === 'textarea' ? <TextAreaField key={field.name} {...props} onChange={(event) => form.setValue(field.name, event.target.value)} /> : <TextField key={field.name} {...props} type={field.type === 'email' ? 'email' : 'text'} maxLength={field.maxLength} onChange={(event) => form.setValue(field.name, event.target.value)} />
      })}</div>
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="duplicateReview" checked={form.values.duplicateReview === 'yes'} aria-invalid={!!form.errors.duplicateReview} aria-describedby={form.errors.duplicateReview ? 'conversion-review-error' : undefined} onChange={(event) => form.setValue('duplicateReview', event.target.checked ? 'yes' : '')} className="mt-1" />I reviewed existing customers and want to prepare a new record.</label>{form.errors.duplicateReview && <p id="conversion-review-error" role="alert" className="text-sm text-danger">{form.errors.duplicateReview}</p>}
    </>}
    <div className="max-w-sm"><SubmitButton pending={form.pending} pendingLabel="Checking and linking…">{!createMode ? 'Confirm customer link' : 'Create customer and link prospect'}</SubmitButton></div>
  </fieldset><p className="text-xs leading-5 text-muted">LIVE: customer POST/retrieve and prospect customer PATCH. DEMO: booking relationship/recovery journal. A failed or uncertain request never marks completion or automatically repeats customer creation.</p></form>
}
export function ConversionPage() {
  const { prospectId = '' } = useParams(), [params] = useSearchParams(), { identity } = useLiveSession(), { data, error: financialError, store } = useDemoSales()
  const prospect = useProspect(prospectId), bookingId = params.get('booking') ?? ''
  const booking = data?.organizationId === identity?.organization.id ? data?.bookings.find((item) => item.id === bookingId && item.prospectId === prospectId && item.confirmedAt) : undefined
  const allowed = !!identity && ['leads:read', 'leads:update', 'customers:read', 'deals:read', 'deals:update'].every((permission) => { const [resource, action] = permission.split(':'); return hasPermission(identity, resource!, action!) })
  return <PageFrame title="Create or link customer" description="Confirmed demo booking → verified live customer relationship. No atomic conversion API exists." showStageNote={false} width="full"><div className="space-y-5"><Link className="inline-flex min-h-11 items-center rounded-sm text-sm underline" to={'/live/sales/prospects/' + encodeURIComponent(prospectId)}>Back to prospect</Link>
    {!allowed ? <DataState kind="empty" title="Customer linking restricted" description="Prospect read/update, customer read and deal read/update access are required." /> : prospect.error ? <DataState kind="error" title="Live prospect unavailable" description={djangoErrorMessage(prospect.error)} onRetry={prospect.retry} /> : !prospect.data ? <DataState kind="loading" title="Loading prospect" description="Checking the live identity before linking." /> : financialError || !data ? <DataState kind={financialError ? 'error' : 'loading'} title="Local booking unavailable" description={financialError ?? 'Reading this organization’s demo booking.'} onRetry={financialError ? store.reload : undefined} /> : !booking ? <DataState kind="empty" title="Confirmed booking required" description="Create and confirm a demo booking for this prospect first. Old free-text bookings are not guessed or attached by name." /> : <SectionCard appearance="section" title={prospect.data.name + ' · ' + booking.title} action={<Badge>LIVE + DEMO steps</Badge>}><ConversionForm key={prospect.data.id + booking.id} prospect={prospect.data} bookingId={booking.id} recordPayment={params.get('recordPayment') === '1'} /></SectionCard>}
  </div></PageFrame>
}
