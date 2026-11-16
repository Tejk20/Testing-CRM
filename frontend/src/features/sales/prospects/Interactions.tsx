import { useState } from 'react'
import { SelectField, TextAreaField, TextField } from '@/components/forms/FormField.tsx'
import { SubmitButton } from '@/components/forms/SubmitButton.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { ActorLabel } from '../workflow/AuditHistory.tsx'
import { createRecordIdProvider } from '@/lib/browser/uuid.ts'
import { usePreviewForm } from '@/hooks/usePreviewForm.ts'
import { todayDate } from '../workflow/model.ts'
import { workflowErrorMessage } from '../workflow/store.ts'
import { useJourney } from './context.ts'
import { contactMethods, interactionOutcomes, prospectInteractions, validateInteraction, type Interaction } from './journey.ts'

const localTimestamp = () => { const now = new Date(); return todayDate(now) + 'T' + String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') }

export function InteractionList({ rows }: { rows: Interaction[] }) {
  const counts = new Map<string, number>(), ordinals = new Map<string, number>()
  for (const item of [...rows].reverse()) if (item.method === 'call') { const count = (counts.get(item.prospectId) ?? 0) + 1; counts.set(item.prospectId, count); ordinals.set(item.id, count) }
  return rows.length ? <ol aria-label="Prospect activity timeline" className="ml-2 border-l border-line pl-6">{rows.map((item, index) => <li key={item.id} className="relative space-y-2 pb-7 text-sm"><span aria-hidden="true" className="absolute -left-[29px] top-1.5 h-2 w-2 rounded-full bg-forest" /><div className="flex flex-wrap justify-between gap-2"><p className="font-medium capitalize">{item.method === 'call' ? 'Call ' + ordinals.get(item.id) : item.method} · {item.outcome.replaceAll('-', ' ')}</p>{index === 0 && <Badge>Newest interaction</Badge>}</div><p className="text-xs text-muted"><time dateTime={item.at}>{new Date(item.at).toLocaleString('en-IN')}</time> · <ActorLabel actor={item.by} /></p><p className="whitespace-pre-wrap break-words">{item.response}</p>{item.notes && <p className="whitespace-pre-wrap break-words text-ink-soft">{item.notes}</p>}<p className="text-xs text-muted">Next follow-up: {item.nextDate || 'Not scheduled'}</p></li>)}</ol> : <DataState kind="empty" title="No interactions yet" description="Record a call or follow-up; each interaction remains a separate history entry." />
}
export function ProspectInteractions({ prospectId }: { prospectId: string }) {
  const { identity } = useLiveSession(), { data, error, store } = useJourney()
  const [adding, setAdding] = useState(false), [notice, setNotice] = useState(false)
  const [getId, setGetId] = useState(() => createRecordIdProvider())
  const [local] = useState(localTimestamp)
  const form = usePreviewForm({ initialValues: { at: local, method: 'call', outcome: 'follow-up', response: '', notes: '', nextDate: '' }, validate: validateInteraction,
    submit: (values, options) => store.addInteraction(prospectId, values, getId(), options), onSuccess: () => { setAdding(false); setNotice(true); setGetId(() => createRecordIdProvider()) }, getErrorMessage: workflowErrorMessage })
  return <SectionCard appearance="section" title="Calls, follow-ups and notes" description="Browser-only history for this organization and origin. Not synchronized across employees or devices." action={<Badge tone="attention">DEMO</Badge>}>
    <div className="space-y-5">{notice && <FormNotice focusOnMount>Interaction appended. Earlier notes were preserved.</FormNotice>}
      {error || !data ? <DataState kind={error ? 'error' : 'loading'} title="Prospect history unavailable" description={error ?? 'Reading local history.'} onRetry={error ? store.reload : undefined} /> : <>
        <p className="text-sm text-ink-soft">Next scheduled follow-up: <strong className="font-medium">{prospectInteractions(data, prospectId)[0]?.nextDate || 'Not scheduled'}</strong></p>
        {!adding && identity && hasPermission(identity, 'leads', 'update') && <button type="button" onClick={() => { setAdding(true); setNotice(false); form.reset(); form.setValue('at', localTimestamp()) }} className="min-h-11 rounded-md bg-forest px-4 text-sm font-medium text-on-brand">Add Call / Follow-up</button>}
        {adding && <form noValidate onSubmit={form.handleSubmit} aria-busy={form.pending} className="space-y-4"><fieldset disabled={form.pending} className="space-y-4"><legend className="mb-2 text-sm font-semibold">New interaction · responsible user: {identity?.user.full_name || identity?.user.email}</legend>{form.submitError && <FormNotice kind="error">{form.submitError}</FormNotice>}
          <div className="grid gap-4 sm:grid-cols-2"><TextField id="interaction-at" name="at" label="Date and time" type="datetime-local" required value={form.values.at} error={form.errors.at} onChange={(event) => form.setValue('at', event.target.value)} /><SelectField id="interaction-method" name="method" label="Contact method" value={form.values.method} error={form.errors.method} onChange={(event) => form.setValue('method', event.target.value)}>{contactMethods.map((method) => <option key={method}>{method}</option>)}</SelectField><SelectField id="interaction-outcome" name="outcome" label="Outcome" value={form.values.outcome} error={form.errors.outcome} onChange={(event) => form.setValue('outcome', event.target.value)}>{interactionOutcomes.map((outcome) => <option key={outcome} value={outcome}>{outcome.replaceAll('-', ' ')}</option>)}</SelectField><TextField id="interaction-next" name="nextDate" label="Next follow-up date" type="date" value={form.values.nextDate} error={form.errors.nextDate} onChange={(event) => form.setValue('nextDate', event.target.value)} /></div>
          <TextAreaField id="interaction-response" name="response" label="Prospect response" required maxLength={500} value={form.values.response} error={form.errors.response} onChange={(event) => form.setValue('response', event.target.value)} /><TextAreaField id="interaction-notes" name="notes" label="Notes" maxLength={2000} value={form.values.notes} error={form.errors.notes} onChange={(event) => form.setValue('notes', event.target.value)} /><div className="max-w-xs"><SubmitButton pending={form.pending} pendingLabel="Appending…">Save interaction</SubmitButton></div></fieldset><button type="button" disabled={form.pending} onClick={() => setAdding(false)} className="min-h-11 rounded-sm text-sm underline">Cancel</button></form>}
        <InteractionList rows={prospectInteractions(data, prospectId)} />
      </>}
    </div>
  </SectionCard>
}
