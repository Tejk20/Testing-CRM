import { Link } from 'react-router'
import { SelectField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { demoOrganizationService } from './services/demoOrganizationService.ts'
import type { OrganizationPreviewService } from './types.ts'
import { useOnboardingDraft } from './useOnboardingDraft.ts'
import { currencyOptions, timeZoneOptions, validateOrganization } from './validation.ts'

export function OrganizationOnboardingPage({ service = demoOrganizationService }: { service?: OrganizationPreviewService }) {
  const { draft, setDraft } = useOnboardingDraft()
  const form = usePreviewForm({
    initialValues: {
      organizationName: draft?.organizationName ?? '', companyName: draft?.company.name ?? '',
      currency: draft?.company.currency ?? 'INR', timeZone: draft?.company.timeZone ?? 'Asia/Kolkata',
    },
    validate: validateOrganization,
    submit: (values, options) => service.previewOrganization(values, options),
    onSuccess: (receipt) => setDraft(receipt.draft),
  })

  return (
    <PageFrame title="Set up your organization" description="Draft your organization and first company. No organization will be created by this preview." showStageNote={false}>
      {form.result ? (
        <div className="space-y-5">
          <FormNotice focusOnMount><strong className="font-semibold">Organization draft ready.</strong> It is held only in this preview flow. No organization, membership or license has been created.</FormNotice>
          <dl className="space-y-3 rounded-md border border-line p-4 text-sm">
            <div><dt className="text-xs text-muted">Organization</dt><dd className="mt-1 break-words font-medium">{form.result.draft.organizationName}</dd></div>
            <div><dt className="text-xs text-muted">First company</dt><dd className="mt-1 break-words font-medium">{form.result.draft.company.name}</dd></div>
            <div className="grid grid-cols-2 gap-4"><div><dt className="text-xs text-muted">Currency</dt><dd className="mt-1">{form.result.draft.company.currency}</dd></div><div><dt className="text-xs text-muted">Time zone</dt><dd className="mt-1 break-words">{form.result.draft.company.timeZone}</dd></div></div>
          </dl>
          <Link to="/workspaces" className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand hover:bg-forest/90">Choose a workspace preview</Link>
          <button type="button" onClick={form.reset} className="rounded-sm text-sm font-medium text-ink-soft underline underline-offset-4">Edit draft details</button>
        </div>
      ) : (
        <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending}>
          <fieldset disabled={form.pending} className="space-y-5">
            <legend className="sr-only">Organization draft details</legend>
            {form.hasErrors && <FormNotice kind="error">Please correct the highlighted fields.</FormNotice>}
            {form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
            <TextField id="organization-name" name="organizationName" label="Organization name" autoComplete="off" placeholder="Your organization" maxLength={120} required value={form.values.organizationName} onChange={(event) => form.setValue('organizationName', event.target.value)} error={form.errors.organizationName} />
            <TextField id="company-name" name="companyName" label="First company name" autoComplete="off" placeholder="Your first company" maxLength={120} required value={form.values.companyName} onChange={(event) => form.setValue('companyName', event.target.value)} error={form.errors.companyName} hint="Company access and additional companies will depend on your organization's permissions." />
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField id="company-currency" name="currency" label="Reporting currency" value={form.values.currency} onChange={(event) => form.setValue('currency', event.target.value)} error={form.errors.currency}>{currencyOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</SelectField>
              <SelectField id="company-timezone" name="timeZone" label="Time zone" value={form.values.timeZone} onChange={(event) => form.setValue('timeZone', event.target.value)} error={form.errors.timeZone}>{timeZoneOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</SelectField>
            </div>
            <SubmitButton pending={form.pending}>Preview organization</SubmitButton>
          </fieldset>
        </form>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5"><Badge>Temporary draft</Badge><Link to="/workspaces" className="rounded-sm text-sm font-medium text-ink-soft underline underline-offset-4">Explore the existing demo</Link></div>
    </PageFrame>
  )
}
