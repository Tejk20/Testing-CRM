import { Link } from 'react-router'
import { PasswordField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { AuthReceipt } from './AuthReceipt.tsx'
import { demoAuthService } from './services/demoAuthService.ts'
import type { AuthPreviewService } from './types.ts'
import { validateLogin } from './validation.ts'

export function LoginPage({ service = demoAuthService }: { service?: AuthPreviewService }) {
  const form = usePreviewForm({
    initialValues: { email: '', password: '' },
    validate: validateLogin,
    submit: (values, options) => service.previewLogin({ email: values.email.trim(), password: values.password }, options),
  })

  return (
    <PageFrame title="Sign in" description="Preview access to your Analytical CRM workspace." showStageNote={false}>
      {form.result ? <AuthReceipt receipt={form.result} next={{ to: '/workspaces', label: 'Choose a demo workspace' }} onReset={form.reset} /> : (
        <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
          <fieldset disabled={form.pending} className="space-y-5">
            <legend className="sr-only">Sign-in details</legend>
            {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
            {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
            <TextField id="login-email" name="email" label="Email address" type="email" autoComplete="off" inputMode="email" placeholder="you@company.com" required value={form.values.email} onChange={(event) => form.setValue('email', event.target.value)} error={form.errors.email} />
            <PasswordField id="login-password" name="password" label="Password" autoComplete="off" required value={form.values.password} onChange={(event) => form.setValue('password', event.target.value)} error={form.errors.password} hint="Use a sample password. This preview does not verify credentials." />
            <div className="text-right"><Link to="/forgot-password" className="rounded-sm text-sm font-medium text-ink-soft underline underline-offset-4">Forgot password?</Link></div>
            <SubmitButton pending={form.pending}>Preview sign-in</SubmitButton>
          </fieldset>
        </form>
      )}
      <p className="mt-6 border-t border-line pt-5 text-sm text-muted">New to Analytical CRM? <Link to="/register" className="rounded-sm font-medium text-ink underline underline-offset-4">Preview registration</Link></p>
    </PageFrame>
  )
}
