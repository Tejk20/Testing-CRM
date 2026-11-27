import { SelectField, TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { useRecordId } from '@/hooks/useRecordId.ts'
import { formatCurrency } from '@/lib/format.ts'
import { useDemoSales } from '../workflow/context.ts'
import { bookingReference, bookingSummary, parseAmount, paymentLabels, todayDate, validatePayment } from '../workflow/model.ts'
import { workflowErrorMessage } from '../workflow/store.ts'
import type { DemoPayment } from '../workflow/types.ts'

export function PaymentForm({ bookingId, canSubmit, onSaved, onCancel }: { bookingId: string; canSubmit: boolean; onSaved: (payment: DemoPayment) => void; onCancel: () => void }) {
  const { store, data } = useDemoSales()
  const requestId = useRecordId()
  const bookings = data?.bookings ?? []
  const payments = data?.payments ?? []
  const form = usePreviewForm({
    initialValues: { bookingId, amount: '', method: 'cash', date: todayDate(), reference: '', notes: '', reviewStatus: 'recorded' },
    validate: (values) => validatePayment(values, bookings, payments),
    submit: ({ reviewStatus, ...receipt }, options) => store.recordPayment(receipt, requestId(), {
      ...options,
      submitForReview: canSubmit && reviewStatus === 'pending-accounts',
    }),
    onSuccess: onSaved, getErrorMessage: workflowErrorMessage,
  })
  const selected = bookings.find((booking) => booking.id === form.values.bookingId)
  const remaining = selected ? bookingSummary(selected, payments).remainingPaise : null
  const received = parseAmount(form.values.amount)
  const remainingAfterSave = received !== null && remaining !== null && received <= remaining ? remaining - received : null
  const money = (paise: number) => formatCurrency(paise / 100, 'INR', 2)

  return <SectionCard appearance="section" title="Record payment" description="Record a receipt for an existing demo booking. This does not collect money.">
    <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
      <fieldset disabled={form.pending} className="space-y-4">
        <legend className="sr-only">Payment details</legend>
        {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
        {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
        <section className="workspace-form-section" aria-label="Payment booking"><h3>Booking and balance</h3><SelectField id="payment-booking" name="bookingId" label="Linked booking" required autoFocus value={form.values.bookingId} error={form.errors.bookingId} onChange={(event) => form.setValue('bookingId', event.target.value)}>
          <option value="">Choose a booking</option>{bookings.filter((booking) => (!booking.prospectId || !!booking.customerId) && (bookingSummary(booking, payments).remainingPaise > 0 || booking.id === form.values.bookingId)).map((booking) => <option key={booking.id} value={booking.id}>{bookingReference(booking)} · {booking.title} · {booking.customer}</option>)}
        </SelectField>
        {remaining !== null && <p className="text-sm text-muted">Balance before this payment <strong className="font-medium text-ink">{money(remaining)}</strong></p>}
        </section>
        <section className="workspace-form-section" aria-label="Receipt information"><h3>Receipt information</h3><div className="grid gap-5 sm:grid-cols-2">
          <TextField id="payment-amount" name="amount" label="Amount received (INR)" required inputMode="decimal" placeholder="0.00" value={form.values.amount} error={form.errors.amount} onChange={(event) => form.setValue('amount', event.target.value)} />
          <SelectField id="payment-method" name="method" label="Payment method" required value={form.values.method} error={form.errors.method} onChange={(event) => { form.setValue('method', event.target.value); form.setValue('reference', '') }}>{Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
          <TextField id="payment-date" name="date" label="Payment date" type="date" max={todayDate()} required value={form.values.date} error={form.errors.date} onChange={(event) => form.setValue('date', event.target.value)} />
          {form.values.method !== 'cash' && <TextField id="payment-reference" name="reference" label="Transaction reference" required maxLength={120} value={form.values.reference} error={form.errors.reference} onChange={(event) => form.setValue('reference', event.target.value)} />}
          {canSubmit && <SelectField id="payment-review-status" name="reviewStatus" label="Accounts review" value={form.values.reviewStatus} onChange={(event) => form.setValue('reviewStatus', event.target.value)}>
            <option value="recorded">Save as recorded</option>
            <option value="pending-accounts">Send to Accounts now</option>
          </SelectField>}
        </div>
        <div role="status" className="text-sm">
          {received !== null && remainingAfterSave !== null && <dl className="grid gap-3 rounded-md border border-line p-3 sm:grid-cols-3">
            <div><dt className="text-muted">Amount received</dt><dd className="font-semibold">{money(received)}</dd></div>
            <div><dt className="text-muted">Remaining after saving</dt><dd className="font-semibold">{money(remainingAfterSave)}</dd></div>
            <div><dt className="text-muted">Payment status after saving</dt><dd className="font-semibold">{remainingAfterSave === 0 ? 'Paid in full' : 'Partially paid'}</dd></div>
          </dl>}
        </div>
        {canSubmit && <p className="text-xs text-muted">Accounts can mark the receipt Verified or Rejected after reviewing it.</p>}
        </section>
        <TextAreaField id="payment-notes" name="notes" label="Notes" maxLength={2000} value={form.values.notes} error={form.errors.notes} onChange={(event) => form.setValue('notes', event.target.value)} />
        <div className="flex flex-wrap items-center gap-4"><div className="min-w-44"><SubmitButton pending={form.pending} pendingLabel="Saving payment…">{canSubmit && form.values.reviewStatus === 'pending-accounts' ? 'Save and submit to Accounts' : 'Save payment'}</SubmitButton></div><button type="button" onClick={onCancel} className="rounded-sm text-sm underline underline-offset-4">Cancel</button></div>
      </fieldset>
    </form>
  </SectionCard>
}
