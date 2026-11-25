import { useId } from 'react'
import type { Delivery } from './service.ts'

export function MailSendFeedback({ result, recipient }: { result: Delivery | null; recipient: string }) {
  if (!result || result.state !== 'sent' || !result.message_id || !/^[a-zA-Z0-9]{1,256}$/.test(result.message_id)) return null
  return <div role="status" aria-live="polite" className="rounded border border-positive/30 bg-positive/5 p-3 text-sm">
    <p className="font-semibold">Email successfully sent</p>
    <p className="mt-1 break-words">To: {result.recipient ?? recipient}</p>
  </div>
}

const labels: Record<string, string> = { sent: 'Sent', processing: 'Sending', uncertain: 'Unconfirmed', failed: 'Failed' }

export function MailSendHistory({ items, expanded, onToggle, busy, connected, onReconcile }: {
  items: Delivery[]; expanded: boolean; onToggle: () => void; busy: boolean; connected: boolean; onReconcile: (id: string) => void
}) {
  const region = useId()
  return <section className="space-y-3 rounded border p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">My send history</h2>
      <button type="button" className="rounded border px-3 py-2 text-sm" aria-expanded={expanded} aria-controls={region} onClick={onToggle}>{expanded ? 'Hide send history' : `Show send history (${items.length})`}</button>
    </div>
    {expanded && <div id={region} className="space-y-3"><p className="text-sm text-muted">Sent confirms Gmail accepted the message. Inbox placement is not confirmed. Unconfirmed messages must be checked before sending again.</p>
      <ul className="space-y-2">{items.map((row) => <li className="space-y-1 rounded border p-3" key={row.id}>
        <p className="break-words text-sm"><strong>{labels[row.state] ?? row.state}</strong> · To: {row.recipient ?? 'Recipient unavailable'}</p>
        {row.created_at && <p className="text-xs text-muted">{new Date(row.created_at).toLocaleString()}</p>}
        {['uncertain', 'processing'].includes(row.state) && <button type="button" className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={busy || !connected} onClick={() => onReconcile(row.id)}>Check Gmail without resending</button>}
      </li>)}</ul>
      {items.length === 0 && <p className="text-sm text-muted">No send attempts yet.</p>}
    </div>}
  </section>
}
