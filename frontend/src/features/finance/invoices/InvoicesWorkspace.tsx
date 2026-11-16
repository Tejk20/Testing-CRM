import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { SelectField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { useDemoSales } from '@/features/sales/workflow/context.ts'
import { ActorLabel } from '@/features/sales/workflow/AuditHistory.tsx'
import { bookingReference } from '@/features/sales/workflow/model.ts'
import { formatWorkflowTime } from '@/features/sales/workflow/reviews.ts'
import { formatCurrency } from '@/lib/format.ts'
import { invoiceAccess, invoiceActionLabels, invoiceLabels, invoiceReference, invoiceTransitionBlock } from './model.ts'
import type { DemoInvoice, InvoiceStatus, InvoiceTransition } from './types.ts'
import { InvoiceDecisionForm, InvoiceForm } from './InvoiceForms.tsx'

const invoiceMoney = (paise: number) => formatCurrency(paise / 100, 'INR', 2)
export function InvoiceBadge({ status }: { status: InvoiceStatus }) { return <Badge tone={status === 'issued' ? 'positive' : status === 'prepared' ? 'attention' : 'neutral'}>{invoiceLabels[status]}</Badge> }

export function InvoicesWorkspace() {
  const { identity } = useLiveSession()
  const { data, error, store } = useDemoSales()
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<InvoiceStatus | 'pending' | 'all'>('pending')
  const [selectedId, setSelectedId] = useState<string | null>(params.get('invoice'))
  const [form, setForm] = useState<'new' | 'edit' | InvoiceTransition | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const details = useRef<HTMLDivElement>(null)
  useEffect(() => { if (selectedId) { details.current?.focus({ preventScroll: true }); details.current?.scrollIntoView({ block: 'start' }) } }, [selectedId])
  if (!identity || !invoiceAccess(identity).read) return <DataState kind="empty" title="Invoice access restricted" description="Invoice read permission is required." />
  if (error || !data) return <DataState kind={error ? 'error' : 'loading'} title="Invoice data unavailable" description={error ?? 'Reading local invoices.'} onRetry={error ? store.reload : undefined} />
  if (data.organizationId !== identity.organization.id) return <DataState kind="error" title="Invoice scope unavailable" description="Sign in again to confirm the current organization." />
  const access = invoiceAccess(identity)
  const selected = data.invoices.find((invoice) => invoice.id === selectedId)
  const booking = selected && data.bookings.find((item) => item.id === selected.bookingId)
  const needle = search.trim().toLowerCase()
  const rows = data.invoices.filter((invoice) => {
    if (status === 'pending' ? !['draft', 'prepared'].includes(invoice.status) : status !== 'all' && invoice.status !== status) return false
    const linked = data.bookings.find((item) => item.id === invoice.bookingId)!
    return !needle || [invoiceReference(invoice), linked.title, linked.customer, bookingReference(linked)].some((value) => value.toLowerCase().includes(needle))
  })
  function saved(invoice: DemoInvoice) { setForm(null); setSelectedId(invoice.id); setNotice('Demo invoice saved. Its history records this change.') }
  const columns: TableColumn<DemoInvoice>[] = [
    { id: 'invoice', label: 'Invoice / customer', render: (invoice) => <div className="max-w-64 whitespace-normal"><p className="font-medium">{invoiceReference(invoice)}</p><p className="mt-1 text-xs text-muted">{data.bookings.find((item) => item.id === invoice.bookingId)?.customer}</p></div> },
    { id: 'date', label: 'Invoice date / due', render: (invoice) => <div>{invoice.date}<p className="mt-1 text-xs text-muted">Due {invoice.dueDate}</p></div> },
    { id: 'amount', label: 'Invoice value (INR)', align: 'right', render: (invoice) => invoiceMoney(invoice.amountPaise) },
    { id: 'status', label: 'Document status', render: (invoice) => <InvoiceBadge status={invoice.status} /> },
    { id: 'details', label: 'Details', render: (invoice) => <button type="button" onClick={() => { setSelectedId(invoice.id); setForm(null); setNotice(null) }} className="min-h-11 rounded-sm font-medium underline underline-offset-4" aria-label={'Open invoice ' + invoiceReference(invoice)}>Open invoice</button> },
  ]
  if (form === 'new' && access.create) return <div className="space-y-6"><button type="button" onClick={() => setForm(null)} className="min-h-11 rounded-sm text-sm font-medium underline">Back to invoices</button><SectionCard appearance="section" title="Prepare invoice" description="Create a browser-demo document from an existing booking."><InvoiceForm onSaved={saved} onCancel={() => setForm(null)} /></SectionCard></div>
  return <div className="space-y-5">
    {notice && <FormNotice focusOnMount>{notice}</FormNotice>}
    {selectedId && <button type="button" onClick={() => { setSelectedId(null); setForm(null) }} className="min-h-11 rounded-sm text-sm font-medium underline">Back to invoices</button>}
    {!selectedId && <SectionCard appearance="section" title="Invoice queue" description="Drafts and prepared documents are pending invoices, not payment receipts." action={access.create && <button type="button" onClick={() => { setForm('new'); setSelectedId(null); setNotice(null) }} className="min-h-11 rounded-md bg-forest px-4 py-2 text-sm font-medium text-on-brand">New invoice</button>}>
      <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><TextField id="invoice-search" name="search" label="Search invoices" type="search" placeholder="Customer, booking or invoice reference" value={search} onChange={(event) => setSearch(event.target.value)} /><SelectField id="invoice-status" name="status" label="Document status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="pending">Pending · drafts and awaiting issue</option>{Object.entries(invoiceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="all">All invoices</option></SelectField></div>
        <p role="status" className="text-xs text-muted">{rows.length} shown · {data.invoices.filter((invoice) => invoice.status === 'draft').length} drafts · {data.invoices.filter((invoice) => invoice.status === 'prepared').length} awaiting issue</p>
        {rows.length ? <DataTable caption="Organization-scoped demo invoice queue" rows={rows} columns={columns} rowKey={(invoice) => invoice.id} /> : <DataState kind="empty" title="No invoices in this view" description="Change the filters, or prepare a draft from a Sales booking." />}
      </div>
    </SectionCard>}
    {selectedId && !selected && <DataState kind="empty" title="Invoice unavailable" description="This invoice is unavailable in the current organization." />}
    {selected && booking && <div ref={details} tabIndex={-1} className="min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-focus" aria-label="Selected invoice details"><SectionCard appearance="section" title={invoiceReference(selected)} description="Browser-only document preview · not a tax invoice" action={<InvoiceBadge status={selected.status} />}>
      <div className="space-y-5">
        <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted">Bill to · booking snapshot</dt><dd className="mt-1 break-words">{booking.customer}</dd></div><div><dt className="text-xs text-muted">Service / booking</dt><dd className="mt-1 break-words">{booking.title} · {bookingReference(booking)}</dd></div><div><dt className="text-xs text-muted">Full booking value</dt><dd className="mt-1 font-semibold">{invoiceMoney(selected.amountPaise)}</dd></div><div><dt className="text-xs text-muted">Invoice date / due</dt><dd className="mt-1">{selected.date} / {selected.dueDate}</dd></div></dl>
        {selected.notes && <p className="whitespace-pre-wrap break-words text-sm">{selected.notes}</p>}
        {!form && <div className="flex flex-wrap gap-3">{access.edit && selected.status === 'draft' && <button type="button" onClick={() => setForm('edit')} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium">Edit draft</button>}{(['prepared', 'issued', 'returned', 'cancelled'] as const).filter((action) => !invoiceTransitionBlock(identity, selected, action)).map((action) => <button key={action} type="button" onClick={() => setForm(action)} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium">{action === 'prepared' ? 'Submit for issue' : action === 'issued' ? 'Issue invoice' : action === 'returned' ? 'Return to draft' : 'Cancel invoice'}</button>)}</div>}
        {selected.status === 'prepared' && invoiceAccess(identity).issue && invoiceTransitionBlock(identity, selected, 'issued') && <FormNotice>{invoiceTransitionBlock(identity, selected, 'issued')}</FormNotice>}
        {selected.status === 'issued' && <p className="text-xs text-muted">Issued documents are final. Credit notes, reversals, legal numbering and delivery require backend contracts.</p>}
        {form === 'edit' && access.edit && selected.status === 'draft' && <InvoiceForm key={selected.id} invoice={selected} onSaved={saved} onCancel={() => setForm(null)} />}
        {form && form !== 'new' && form !== 'edit' && <InvoiceDecisionForm key={selected.id + form} invoice={selected} action={form} onSaved={saved} onCancel={() => setForm(null)} />}
        <section aria-label="Invoice audit history" className="space-y-3"><h3 className="text-sm font-semibold">Invoice audit history</h3><ol className="divide-y divide-line rounded-md border border-line px-4">{selected.history.map((event) => <li key={event.sequence} className="space-y-1 py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{invoiceActionLabels[event.action]}</span><time dateTime={event.at} className="text-xs text-muted">{formatWorkflowTime(event.at)}</time></div><p><ActorLabel actor={event.by} /></p><p className="text-xs text-muted">{event.from ? invoiceLabels[event.from] + ' → ' : ''}{invoiceLabels[event.to]} · Invoice {event.values.date} · Due {event.values.dueDate}</p>{event.reason && <p className="whitespace-pre-wrap break-words">{event.reason}</p>}{event.values.notes && <p className="whitespace-pre-wrap break-words text-xs text-muted">Saved notes: {event.values.notes}</p>}</li>)}</ol></section>
      </div>
    </SectionCard></div>}
  </div>
}
