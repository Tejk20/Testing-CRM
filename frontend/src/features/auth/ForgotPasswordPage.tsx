import { Link } from 'react-router'
import { TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { AuthReceipt } from './AuthReceipt.tsx'
import { demoAuthService } from './services/demoAuthService.ts'
import type { AuthPreviewService } from './types.ts'
import { validatePasswordReset } from './validation.ts'

export function ForgotPasswordPage({ service = demoAuthService }: { service?: AuthPreviewService }) {
  const form = usePreviewForm({
    initialValues: { email: '' },
    validate: validatePasswordReset,
    submit: (values, options) => service.previewPasswordReset({ email: values.email.trim() }, options),
  })

  return (
    <PageFrame title="Forgot password?" description="Preview the recovery request form. Email delivery is not connected." showStageNote={false}>
      {form.result ? <AuthReceipt receipt={form.result} next={{ to: '/login', label: 'Back to sign-in preview' }} onReset={form.reset} /> : (
        <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
          <fieldset disabled={form.pending} className="space-y-5">
            <legend className="sr-only">Password recovery details</legend>
            {form.hasErrors && <FormNotice kind="error">Please correct the highlighted field.</FormNotice>}
            {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
            <TextField id="reset-email" name="email" label="Email address" type="email" autoComplete="off" inputMode="email" placeholder="you@company.com" required value={form.values.email} onChange={(event) => form.setValue('email', event.target.value)} error={form.errors.email} hint="Use a sample address. Submitting this preview will not send an email." />
            <SubmitButton pending={form.pending}>Preview reset request</SubmitButton>
          </fieldset>
        </form>
      )}
      <p className="mt-6 border-t border-line pt-5 text-sm"><Link to="/login" className="rounded-sm font-medium text-ink-soft underline underline-offset-4">Back to sign-in</Link></p>
    </PageFrame>
  )
}
