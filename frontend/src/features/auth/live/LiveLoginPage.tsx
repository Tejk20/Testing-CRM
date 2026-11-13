import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { PasswordField, SelectField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { useLiveSession } from './context.ts'
import type { LiveLoginInput, Organization } from './types.ts'
import { validateLiveLogin } from './validation.ts'
import { liveDestination } from './navigation.ts'

export function LiveLoginPage() {
  const { session, identity } = useLiveSession()
  const location = useLocation()
  const [organizations, setOrganizations] = useState<Organization[]>([])
  const form = usePreviewForm({
    initialValues: { email: '', password: '', organization_id: '' },
    validate: (values) => {
      const errors = validateLiveLogin(values)
      if (organizations.length && !organizations.some((org) => org.id === values.organization_id)) errors.organization_id = 'Choose an organization.'
      return errors
    },
    submit: (values, options) => {
      const input: LiveLoginInput = { email: values.email.trim(), password: values.password }
      if (organizations.length) input.organization_id = values.organization_id
      return session.signIn(input, options)
    },
    onSuccess: (result) => { if (result.requires_org_selection) setOrganizations(result.organizations) },
    getErrorMessage: djangoErrorMessage,
  })
  if (identity) return <Navigate to={liveDestination(identity, location.state?.from)} replace />
  return (
    <PageFrame title="Sign in to your organization" description="Connect to the Django backend using your existing account." showStageNote={false}>
      {organizations.length > 0 && <div className="mb-5"><FormNotice>Choose an organization and re-enter your credentials to continue. Passwords are not retained between submissions.</FormNotice></div>}
      <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
        <fieldset disabled={form.pending} className="space-y-5">
          <legend className="sr-only">Live sign-in details</legend>
          {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
          {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
          {organizations.length > 0 && <SelectField id="live-organization" name="organization_id" label="Organization" value={form.values.organization_id} onChange={(event) => form.setValue('organization_id', event.target.value)} error={form.errors.organization_id}><option value="">Choose an organization</option>{organizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}</SelectField>}
          <TextField id="live-email" name="email" label="Email address" type="email" autoComplete="username" required value={form.values.email} onChange={(event) => form.setValue('email', event.target.value)} error={form.errors.email} />
          <PasswordField id="live-password" name="password" label="Password" autoComplete="current-password" required value={form.values.password} onChange={(event) => form.setValue('password', event.target.value)} error={form.errors.password} />
          <SubmitButton pending={form.pending} pendingLabel="Signing in…">Sign in</SubmitButton>
        </fieldset>
      </form>
      <p className="mt-5 text-xs leading-5 text-muted">Password recovery is not available from the current backend. Contact your administrator.</p>
      <p className="mt-6 border-t border-line pt-5 text-sm"><Link to="/connect/register" className="font-medium underline underline-offset-4">Register a new organization</Link></p>
    </PageFrame>
  )
}
