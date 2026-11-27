import { useState } from 'react'
import { SelectField, TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { CustomerPicker } from '@/features/records/CustomerPicker.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { useRecordId } from '@/hooks/useRecordId.ts'
import { useDemoSales } from '../workflow/context.ts'
import { todayDate, validateBooking, workflowAccess } from '../workflow/model.ts'
import { workflowErrorMessage } from '../workflow/store.ts'
import type { BookingValues, DemoBooking } from '../workflow/types.ts'
import type { Lead } from '@/features/records/service.ts'
import type { ServiceRequestOptions } from '@/lib/api/client.ts'
import { parseAmount } from '../workflow/model.ts'
import { ApiError } from '@/lib/api/errors.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'

export function BookingForm({ onSaved, onCancel, prospect, onCreate }: { onSaved: (booking: DemoBooking, recordPayment: boolean) => void; onCancel: () => void; prospect?: Lead; onCreate?: (values: BookingValues, id: string, options: ServiceRequestOptions) => Promise<DemoBooking> }) {
  const { identity } = useLiveSession()
  const canLink = !!identity && hasPermission(identity, 'customers', 'read')
  const [source, setSource] = useState(canLink ? 'django' : 'demo')
  const { store } = useDemoSales()
  const requestId = useRecordId()
  const canRecordPayment = !!identity && workflowAccess(identity).record
  const [recordPayment, setRecordPayment] = useState(false)
  const form = usePreviewForm({
    initialValues: { customer: prospect?.name ?? '', customerId: prospect?.customer ?? null, prospectId: prospect?.id ?? null, confirmed: false, title: '', amount: prospect && parseAmount(prospect.estimated_value) !== null ? prospect.estimated_value : '', date: todayDate(), notes: '' } as BookingValues,
    validate: (values) => {
      const errors = validateBooking(values)
      if (!prospect && source === 'django' && !values.customerId) { delete errors.customer; errors.customerId = 'Choose a customer returned by Django.' }
      return errors
    },
    submit: (values, options) => onCreate ? onCreate(values, requestId(), options) : store.createBooking(values, requestId(), options),
    onSuccess: (booking) => onSaved(booking, canRecordPayment && recordPayment), getErrorMessage: (cause) => cause instanceof ApiError ? djangoErrorMessage(cause) : workflowErrorMessage(cause),
  })
  return <SectionCard appearance="section" title="Booking information" description="Review the contact, service and confirmation before saving this demo booking.">
    <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
      <fieldset disabled={form.pending} className="space-y-4">
        <legend className="sr-only">Booking details</legend>
        {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
        {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
        <section className="workspace-form-section" aria-label="Booking contact"><h3>{prospect ? 'Selected prospect' : 'Customer information'}</h3>
          {prospect ? <div className="space-y-2"><p className="text-sm font-medium">Prospect · {prospect.name}</p><p className="break-words text-sm text-muted">{prospect.email || 'No email'} · {prospect.phone || 'No phone'}</p><p className="text-xs leading-5 text-muted">{prospect.customer ? 'A live customer is already linked to this prospect.' : 'Confirm this booking first, then create/link the customer before payment.'}</p></div> : <div className="min-w-0 space-y-3"><SelectField id="booking-customer-source" name="customerSource" label="Customer source" value={source} onChange={(event) => { setSource(event.target.value); form.setValue('customerId', null); form.setValue('customer', '') }}>{canLink && <option value="django">Link an existing Django customer</option>}<option value="demo">Free-text demo customer</option></SelectField>
          {source === 'django' && canLink ? <CustomerPicker id="booking-customer" name="customerId" value={form.values.customerId ?? ''} required error={form.errors.customerId ?? form.errors.customer} onChange={(customer) => { form.setValue('customerId', customer?.id ?? null); form.setValue('customer', customer?.name ?? '') }} /> : <TextField id="booking-customer-name" name="customer" label="Demo customer name" required maxLength={200} value={form.values.customer} error={form.errors.customer} onChange={(event) => form.setValue('customer', event.target.value)} />}
          <p className="text-xs leading-5 text-muted">The booking remains browser-only. Linking saves a customer ID and name snapshot locally; it does not create a Django booking.</p></div>}
        </section>
        <section className="workspace-form-section" aria-label="Service and booking value"><h3>Service and booking value</h3><div className="grid gap-5 sm:grid-cols-2">
          <TextField id="booking-title" name="title" label="Title / service" required maxLength={200} value={form.values.title} error={form.errors.title} onChange={(event) => form.setValue('title', event.target.value)} />
          <TextField id="booking-amount" name="amount" label="Booking amount (INR)" required inputMode="decimal" placeholder="0.00" value={form.values.amount} error={form.errors.amount} onChange={(event) => form.setValue('amount', event.target.value)} />
          <TextField id="booking-date" name="date" label="Booking date" type="date" required value={form.values.date} error={form.errors.date} onChange={(event) => form.setValue('date', event.target.value)} />
          {canRecordPayment && <SelectField id="booking-payment-status" label="Payment status" value={recordPayment ? 'received' : 'awaiting'} onChange={(event) => setRecordPayment(event.target.value === 'received')}>
            <option value="awaiting">Awaiting payment</option>
            <option value="received">Payment received — record receipt</option>
          </SelectField>}
        </div>
        <p className="text-xs text-muted">Record the amount actually received. Accounts verifies the receipt after Sales submits it.</p>
        </section>
        <section className="workspace-form-section" aria-label="Booking notes and confirmation"><h3>Notes and confirmation</h3>
        <TextAreaField id="booking-notes" name="notes" label="Notes" maxLength={2000} value={form.values.notes} error={form.errors.notes} onChange={(event) => form.setValue('notes', event.target.value)} />
        {prospect && <div><label className="flex items-start gap-3 text-sm"><input type="checkbox" name="confirmed" checked={form.values.confirmed === true} aria-invalid={!!form.errors.confirmed} aria-describedby={form.errors.confirmed ? 'booking-confirmed-error' : undefined} onChange={(event) => form.setValue('confirmed', event.target.checked)} className="mt-1" />The prospect has confirmed this booking.</label>{form.errors.confirmed && <p id="booking-confirmed-error" role="alert" className="mt-2 text-sm text-danger">{form.errors.confirmed}</p>}</div>}
        </section>
        <div className="flex flex-wrap items-center gap-4"><div className="min-w-44"><SubmitButton pending={form.pending} pendingLabel="Saving booking…">{prospect ? 'Confirm and save booking' : 'Save booking'}</SubmitButton></div><button type="button" onClick={onCancel} className="rounded-sm text-sm underline underline-offset-4">Cancel</button></div>
      </fieldset>
    </form>
  </SectionCard>
}
