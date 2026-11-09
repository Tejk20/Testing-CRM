import { useState } from 'react'
import { TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { useDemoSales } from '../workflow/context.ts'
import { todayDate, validateBooking } from '../workflow/model.ts'
import { workflowErrorMessage } from '../workflow/store.ts'
import type { DemoBooking } from '../workflow/types.ts'

export function BookingForm({ onSaved, onCancel }: { onSaved: (booking: DemoBooking) => void; onCancel: () => void }) {
  const { store } = useDemoSales()
  const [requestId] = useState(() => crypto.randomUUID())
  const form = usePreviewForm({
    initialValues: { customer: '', title: '', amount: '', date: todayDate(), notes: '' },
    validate: validateBooking,
    submit: (values, options) => store.createBooking(values, requestId, options),
    onSuccess: onSaved, getErrorMessage: workflowErrorMessage,
  })
  return <SectionCard title="New booking" description="Create a booking in this organization’s local demo.">
    <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
      <fieldset disabled={form.pending} className="space-y-4">
        <legend className="sr-only">Booking details</legend>
        {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
        {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id="booking-customer" name="customer" label="Customer" required maxLength={200} autoFocus value={form.values.customer} error={form.errors.customer} onChange={(event) => form.setValue('customer', event.target.value)} />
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
