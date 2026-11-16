import { useState } from 'react'
import { SelectField, TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { useRecordId } from '@/hooks/useRecordId.ts'
import { useDemoSales } from '@/features/sales/workflow/context.ts'
import { bookingReference, todayDate } from '@/features/sales/workflow/model.ts'
import { workflowErrorMessage } from '@/features/sales/workflow/store.ts'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { invoiceActionLabels, invoiceTransitionBlock, validateInvoice } from './model.ts'
import type { DemoInvoice, InvoiceTransition, InvoiceValues } from './types.ts'

export function InvoiceForm({ invoice, onSaved, onCancel }: { invoice?: DemoInvoice; onSaved: (invoice: DemoInvoice) => void; onCancel: () => void }) {
  const { data, store } = useDemoSales()
  const requestId = useRecordId()
  const [revision] = useState(invoice?.history.length ?? 0)
  const bookings = data?.bookings ?? []
  const eligible = bookings.filter((booking) => invoice?.bookingId === booking.id || !data?.invoices.some((item) => item.bookingId === booking.id && item.status !== 'cancelled'))
  const form = usePreviewForm({
    initialValues: invoice ? { bookingId: invoice.bookingId, date: invoice.date, dueDate: invoice.dueDate, notes: invoice.notes } : { bookingId: '', date: todayDate(), dueDate: todayDate(), notes: '' },
    validate: (values: InvoiceValues) => validateInvoice(values, bookings),
    submit: (values, options) => invoice ? store.updateInvoice(invoice.id, values, revision, options) : store.createInvoice(values, requestId(), options),
    onSuccess: onSaved, getErrorMessage: workflowErrorMessage,
  })
  const linked = bookings.find((booking) => booking.id === form.values.bookingId)
  return <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending} className="space-y-4">
    <fieldset disabled={form.pending} className="space-y-4">
      <legend className="mb-3 text-sm font-semibold">{invoice ? 'Edit draft' : 'New invoice draft'}</legend>
      {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
      {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
      <SelectField id="invoice-booking" name="bookingId" label="Booking" required disabled={!!invoice} value={form.values.bookingId} error={form.errors.bookingId} onChange={(event) => form.setValue('bookingId', event.target.value)}><option value="">Choose an uninvoiced booking</option>{eligible.map((booking) => <option key={booking.id} value={booking.id}>{booking.customer} · {booking.title} · {bookingReference(booking)}</option>)}</SelectField>
      {!eligible.length && <p className="text-sm text-muted">There are no eligible bookings. Sales must create a booking, or open an existing invoice.</p>}
      <p className="text-xs leading-5 text-muted">The invoice uses the full booking value{linked ? `: INR ${(linked.amountPaise / 100).toFixed(2)}` : ''}. One active invoice per booking; tax, discounts and legal numbering await backend contracts.</p>
      <div className="grid gap-4 sm:grid-cols-2"><TextField id="invoice-date" name="date" label="Invoice date" type="date" required value={form.values.date} error={form.errors.date} onChange={(event) => form.setValue('date', event.target.value)} /><TextField id="invoice-due" name="dueDate" label="Due date" type="date" required value={form.values.dueDate} error={form.errors.dueDate} onChange={(event) => form.setValue('dueDate', event.target.value)} /></div>
      <TextAreaField id="invoice-notes" name="notes" label="Invoice notes" maxLength={2000} value={form.values.notes} error={form.errors.notes} onChange={(event) => form.setValue('notes', event.target.value)} />
      <div className="max-w-xs"><SubmitButton pending={form.pending} pendingLabel="Saving draft…">Save draft</SubmitButton></div>
    </fieldset>
    <button type="button" disabled={form.pending} onClick={onCancel} className="min-h-11 rounded-sm text-sm underline underline-offset-4 disabled:opacity-40">Cancel editing</button>
  </form>
}

export function InvoiceDecisionForm({ invoice, action, onSaved, onCancel }: { invoice: DemoInvoice; action: InvoiceTransition; onSaved: (invoice: DemoInvoice) => void; onCancel: () => void }) {
  const { store } = useDemoSales()
  const { identity } = useLiveSession()
  const [revision] = useState(invoice.history.length)
  const block = identity ? invoiceTransitionBlock(identity, invoice, action) : 'Sign in to continue.'
  const required = action === 'returned' || action === 'cancelled'
  const form = usePreviewForm({
    initialValues: { reason: '' },
    validate: (values) => required && !values.reason.trim() ? { reason: 'Enter a reason.' } : values.reason.trim().length > 2000 ? { reason: 'Use 2,000 characters or fewer.' } : {},
    submit: (values, options) => store.transitionInvoice(invoice.id, action, values.reason, revision, options),
    onSuccess: onSaved, getErrorMessage: workflowErrorMessage,
  })
  return <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending} className="space-y-4 rounded-md border border-line p-4">
    {block && <FormNotice>{block}</FormNotice>}
    {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
    <fieldset disabled={form.pending || !!block} className="space-y-4"><legend className="mb-2 text-sm font-semibold">Confirm · {invoiceActionLabels[action]}</legend>
      <TextAreaField id="invoice-reason" name="reason" label={required ? 'Reason' : 'Review note (optional)'} required={required} maxLength={2000} autoFocus value={form.values.reason} error={form.errors.reason} onChange={(event) => form.setValue('reason', event.target.value)} />
      <p className="text-xs leading-5 text-muted">{action === 'issued' ? 'This freezes the local demo invoice. It does not generate a legal invoice, send it or collect money.' : action === 'cancelled' ? 'Cancellation is final. The booking and its payment history remain unchanged.' : 'The change and your identity will be recorded in this invoice’s history.'}</p>
      <div className="max-w-xs"><SubmitButton pending={form.pending} pendingLabel="Saving status…">Confirm {action === 'returned' ? 'return to draft' : action === 'prepared' ? 'preparation' : action === 'issued' ? 'issue' : 'cancellation'}</SubmitButton></div>
    </fieldset>
    <button type="button" disabled={form.pending} onClick={onCancel} className="min-h-11 rounded-sm text-sm underline underline-offset-4 disabled:opacity-40">Close confirmation</button>
  </form>
}
