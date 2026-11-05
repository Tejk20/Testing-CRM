import { Link } from 'react-router'
import { PasswordField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { AuthReceipt } from './AuthReceipt.tsx'
import { demoAuthService } from './services/demoAuthService.ts'
import type { AuthPreviewService } from './types.ts'
import { validateRegistration } from './validation.ts'

export function RegisterPage({ service = demoAuthService }: { service?: AuthPreviewService }) {
  const form = usePreviewForm({
    initialValues: { fullName: '', email: '', password: '', confirmPassword: '' },
    validate: validateRegistration,
    submit: (values, options) => service.previewRegistration({ fullName: values.fullName.trim(), email: values.email.trim(), password: values.password }, options),
  })

  return (
    <PageFrame title="Create your account" description="Preview registration before setting up your organization." showStageNote={false}>
      {form.result ? <AuthReceipt receipt={form.result} next={{ to: '/onboarding', label: 'Preview organization setup' }} onReset={form.reset} /> : (
        <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
          <fieldset disabled={form.pending} className="space-y-5">
            <legend className="sr-only">Registration details</legend>
            {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
            {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
            <TextField id="register-name" name="fullName" label="Full name" autoComplete="off" maxLength={80} placeholder="Your name" required value={form.values.fullName} onChange={(event) => form.setValue('fullName', event.target.value)} error={form.errors.fullName} />
            <TextField id="register-email" name="email" label="Email address" type="email" autoComplete="off" inputMode="email" placeholder="you@company.com" required value={form.values.email} onChange={(event) => form.setValue('email', event.target.value)} error={form.errors.email} />
            <PasswordField id="register-password" name="password" label="Password" autoComplete="new-password" required value={form.values.password} onChange={(event) => form.setValue('password', event.target.value)} error={form.errors.password} hint="Use a sample password with at least 8 characters. This is a demo input check." />
            <PasswordField id="register-confirm" name="confirmPassword" label="Confirm password" autoComplete="new-password" required value={form.values.confirmPassword} onChange={(event) => form.setValue('confirmPassword', event.target.value)} error={form.errors.confirmPassword} />
            <SubmitButton pending={form.pending}>Preview registration</SubmitButton>
          </fieldset>
        </form>
      )}
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">Already have an account? <Link to="/login" className="rounded-sm font-medium text-ink underline underline-offset-4">Sign-in preview</Link></p>
    </PageFrame>
  )
}
