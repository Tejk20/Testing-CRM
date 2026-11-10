import { TextAreaField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { useDemoSales } from '@/features/sales/workflow/context.ts'
import { validateVerification, verificationBlock } from '@/features/sales/workflow/model.ts'
import { workflowErrorMessage } from '@/features/sales/workflow/store.ts'
import type { DemoPayment, VerificationValues } from '@/features/sales/workflow/types.ts'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'

export function VerificationForm({ payment, outcome, onDone, onCancel, onBusy }: {
  payment: DemoPayment; outcome: VerificationValues['outcome']; onDone: (payment: DemoPayment) => void; onCancel: () => void; onBusy: (busy: boolean) => void
}) {
  const { store } = useDemoSales()
  const { identity } = useLiveSession()
  const block = identity ? verificationBlock(identity, payment) : 'Sign in to continue.'
  const rejected = outcome === 'rejected'
  const form = usePreviewForm({
    initialValues: { outcome, reason: '' },
    validate: validateVerification,
    submit: async (values, options) => {
      onBusy(true)
      try { return await store.decidePayment(payment.id, values, options) }
      finally { onBusy(false) }
    },
    onSuccess: onDone,
    getErrorMessage: workflowErrorMessage,
  })
  return <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending} className="space-y-4 rounded-md border border-line bg-paper p-4">
    <fieldset disabled={form.pending || !!block} className="space-y-4">
      <legend className="mb-2 text-sm font-semibold">{rejected ? 'Confirm rejection' : 'Confirm approval'}</legend>
      {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
      <TextAreaField id="verification-reason" name="reason" label={rejected ? 'Rejection reason' : 'Decision note (optional)'} required={rejected} autoFocus maxLength={2000} value={form.values.reason} error={form.errors.reason} onChange={(event) => form.setValue('reason', event.target.value)} />
      <p className="text-xs leading-5 text-muted">{rejected ? 'The receipt will remain in history and its amount will be released for a distinct replacement receipt.' : 'This records an approval only in the local demo.'} This decision is final in this phase.</p>
      <div className="max-w-xs"><SubmitButton pending={form.pending} pendingLabel="Saving decision…">{rejected ? 'Confirm rejection' : 'Confirm approval'}</SubmitButton></div>
    </fieldset>
    {block && !form.pending && <FormNotice>{block}</FormNotice>}
    <button type="button" disabled={form.pending} onClick={onCancel} className="min-h-10 rounded-sm text-sm underline underline-offset-4 disabled:opacity-40">Cancel decision</button>
  </form>
}
