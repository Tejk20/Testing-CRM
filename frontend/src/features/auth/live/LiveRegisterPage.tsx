import { Link } from 'react-router'
import { PasswordField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { useLiveSession } from './context.ts'
import { validateLiveRegistration } from './validation.ts'

export function LiveRegisterPage() {
  const { session, identity } = useLiveSession()
  const form = usePreviewForm({
    initialValues: { organization_name: '', full_name: '', email: '', password: '', confirmPassword: '' },
    validate: validateLiveRegistration,
    submit: (values, options) => session.register({
      organization_name: values.organization_name.trim(), full_name: values.full_name.trim(),
      email: values.email.trim(), password: values.password,
    }, options),
    getErrorMessage: djangoErrorMessage,
  })
  return (
    <PageFrame title="Register your organization" description="Create an organization and its CEO account in the connected backend." showStageNote={false}>
      {form.result ? <div className="space-y-5">
        <FormNotice focusOnMount>Organization created: {form.result.organization.name}. {form.result.connected ? 'Your account is signed in.' : 'Account verification could not finish. Sign in using the account you just created; do not register it again.'}</FormNotice>
        <Link to={form.result.connected && identity ? '/live/dashboard' : '/connect/login'} className="inline-flex min-h-11 items-center rounded-md bg-forest px-4 py-2 text-sm font-medium text-on-brand">{form.result.connected && identity ? 'Open organization workspace' : 'Go to sign in'}</Link>
      </div> : <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
        <fieldset disabled={form.pending} className="space-y-5">
          <legend className="sr-only">Organization registration</legend>
          {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
          {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
          <TextField id="live-org-name" name="organization_name" label="Organization name" required maxLength={200} value={form.values.organization_name} onChange={(event) => form.setValue('organization_name', event.target.value)} error={form.errors.organization_name} />
          <TextField id="live-full-name" name="full_name" label="Full name" required autoComplete="name" maxLength={150} value={form.values.full_name} onChange={(event) => form.setValue('full_name', event.target.value)} error={form.errors.full_name} />
          <TextField id="live-register-email" name="email" label="Email address" type="email" autoComplete="username" required value={form.values.email} onChange={(event) => form.setValue('email', event.target.value)} error={form.errors.email} />
          <PasswordField id="live-register-password" name="password" label="Password" autoComplete="new-password" required value={form.values.password} onChange={(event) => form.setValue('password', event.target.value)} error={form.errors.password} hint="At least 8 characters. The backend also checks common, numeric and similar passwords." />
          <PasswordField id="live-register-confirm" name="confirmPassword" label="Confirm password" autoComplete="new-password" required value={form.values.confirmPassword} onChange={(event) => form.setValue('confirmPassword', event.target.value)} error={form.errors.confirmPassword} />
          <p className="text-xs leading-5 text-muted">Submitting creates real records and the backend’s trial license. If the result is uncertain, try signing in before submitting registration again. Company preferences and additional companies are not supported by this endpoint.</p>
          <SubmitButton pending={form.pending} pendingLabel="Creating organization…">Create organization and account</SubmitButton>
        </fieldset>
      </form>}
      <p className="mt-6 border-t border-line pt-5 text-sm"><Link to="/connect/login" className="font-medium underline underline-offset-4">Back to sign in</Link></p>
    </PageFrame>
  )
}
