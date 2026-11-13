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
import { todayDate, validateBooking } from '../workflow/model.ts'
import { workflowErrorMessage } from '../workflow/store.ts'
import type { BookingValues, DemoBooking } from '../workflow/types.ts'

export function BookingForm({ onSaved, onCancel }: { onSaved: (booking: DemoBooking) => void; onCancel: () => void }) {
  const { identity } = useLiveSession()
  const canLink = !!identity && hasPermission(identity, 'customers', 'read')
  const [source, setSource] = useState(canLink ? 'django' : 'demo')
  const { store } = useDemoSales()
  const requestId = useRecordId()
  const form = usePreviewForm({
    initialValues: { customer: '', customerId: null, title: '', amount: '', date: todayDate(), notes: '' } as BookingValues,
    validate: (values) => {
      const errors = validateBooking(values)
      if (source === 'django' && !values.customerId) { delete errors.customer; errors.customerId = 'Choose a customer returned by Django.' }
      return errors
    },
    submit: (values, options) => store.createBooking(values, requestId(), options),
    onSuccess: onSaved, getErrorMessage: workflowErrorMessage,
  })
  return <SectionCard title="New booking" description="Create a booking in this organization’s local demo.">
    <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
      <fieldset disabled={form.pending} className="space-y-4">
        <legend className="sr-only">Booking details</legend>
        {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
        {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0 space-y-3"><SelectField id="booking-customer-source" name="customerSource" label="Customer source" value={source} onChange={(event) => { setSource(event.target.value); form.setValue('customerId', null); form.setValue('customer', '') }}>{canLink && <option value="django">Link an existing Django customer</option>}<option value="demo">Free-text demo customer</option></SelectField>
          {source === 'django' && canLink ? <CustomerPicker id="booking-customer" name="customerId" value={form.values.customerId ?? ''} required error={form.errors.customerId ?? form.errors.customer} onChange={(customer) => { form.setValue('customerId', customer?.id ?? null); form.setValue('customer', customer?.name ?? '') }} /> : <TextField id="booking-customer-name" name="customer" label="Demo customer name" required maxLength={200} value={form.values.customer} error={form.errors.customer} onChange={(event) => form.setValue('customer', event.target.value)} />}
          <p className="text-xs leading-5 text-muted">The booking remains browser-only. Linking saves a customer ID and name snapshot locally; it does not create a Django booking.</p></div>
          <TextField id="booking-title" name="title" label="Title / service" required maxLength={200} value={form.values.title} error={form.errors.title} onChange={(event) => form.setValue('title', event.target.value)} />
          <TextField id="booking-amount" name="amount" label="Booking amount (INR)" required inputMode="decimal" placeholder="0.00" value={form.values.amount} error={form.errors.amount} onChange={(event) => form.setValue('amount', event.target.value)} />
          <TextField id="booking-date" name="date" label="Booking date" type="date" required value={form.values.date} error={form.errors.date} onChange={(event) => form.setValue('date', event.target.value)} />
        </div>
        <TextAreaField id="booking-notes" name="notes" label="Notes" maxLength={2000} value={form.values.notes} error={form.errors.notes} onChange={(event) => form.setValue('notes', event.target.value)} />
        <div className="flex flex-wrap items-center gap-4"><div className="min-w-44"><SubmitButton pending={form.pending} pendingLabel="Saving booking…">Save booking</SubmitButton></div><button type="button" onClick={onCancel} className="rounded-sm text-sm underline underline-offset-4">Cancel</button></div>
      </fieldset>
    </form>
  </SectionCard>
}
