import { auditLabels } from './audit.ts'
import { paymentStatusLabels } from './model.ts'
import { formatWorkflowTime } from './reviews.ts'
import type { DemoActor, DemoSalesData } from './types.ts'

export function ActorLabel({ actor }: { actor: DemoActor }) {
  return <span className="break-words">{actor.name || actor.id}{actor.role && <span className="ml-1 text-xs capitalize text-muted">({actor.role === 'ceo' ? 'CEO' : actor.role})</span>}</span>
}
export function AuditHistory({ data, bookingId, paymentId }: { data: DemoSalesData; bookingId: string; paymentId?: string }) {
  const events = data.audit.filter((event) => event.bookingId === bookingId && (!paymentId || event.paymentId === paymentId || event.paymentId === null))
  return <section aria-label="Audit history" className="space-y-3">
    <h4 className="text-sm font-semibold">Audit history</h4>
    <ol className="divide-y divide-line rounded-md border border-line bg-paper px-4">
      {events.map((event) => <li key={event.id} className="py-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium">{auditLabels[event.action]}</span><time dateTime={event.at} className="text-xs text-muted">{formatWorkflowTime(event.at)}</time></div>
        <p className="mt-1 text-ink-soft"><ActorLabel actor={event.by} /></p>
        {event.to && <p className="mt-1 text-xs text-muted">{event.from ? paymentStatusLabels[event.from] + ' → ' : ''}{paymentStatusLabels[event.to]}</p>}
        {event.reason && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-soft">{event.reason}</p>}
        {event.legacy && <p className="mt-1 text-xs text-muted">From previously saved records; actor name and role were not recorded.</p>}
      </li>)}
    </ol>
  </section>
}
