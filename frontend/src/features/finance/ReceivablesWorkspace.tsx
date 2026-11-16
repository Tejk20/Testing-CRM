import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SelectField, TextField } from '@/components/forms/FormField.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { MetricCard } from '@/components/ui/MetricCard.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { useDemoSales } from '@/features/sales/workflow/context.ts'
import { ActorLabel } from '@/features/sales/workflow/AuditHistory.tsx'
import { PaymentStatusBadge } from '@/features/sales/workflow/PaymentStatusBadge.tsx'
import { bookingReference, paymentLabels, paymentReference, todayDate } from '@/features/sales/workflow/model.ts'
import type { DemoPayment } from '@/features/sales/workflow/types.ts'
import { formatCurrency } from '@/lib/format.ts'
import { invoiceLabels, invoiceReference, selectReceivables } from './invoices/model.ts'
import { WorkspaceNav } from '@/components/ui/WorkspaceNav.tsx'

const money = (paise: number) => formatCurrency(paise / 100, 'INR', 2)
type BalanceFilter = 'all' | 'open' | 'overdue' | 'settled' | 'uninvoiced'
type ReceivableRow = NonNullable<ReturnType<typeof selectReceivables>>['rows'][number]

export function ReceivablesWorkspace() {
  const { identity } = useLiveSession()
  const { data, error, store } = useDemoSales()
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<BalanceFilter>('all')
  const [customerKey, setCustomerKey] = useState(params.get('customer') ?? '')
  const [historyView, setHistoryView] = useState(!!params.get('customer'))
  const details = useRef<HTMLDivElement>(null)
  useEffect(() => { if (customerKey) { details.current?.focus({ preventScroll: true }); details.current?.scrollIntoView({ block: 'start' }) } }, [customerKey])
  if (error || !data) return <DataState kind={error ? 'error' : 'loading'} title="Receivables unavailable" description={error ?? 'Reading local financial records.'} onRetry={error ? store.reload : undefined} />
  const result = selectReceivables(data, identity, todayDate())
  if (!result || !identity) return <DataState kind="empty" title="Financial history restricted" description="Both invoice-read and payment-read permissions are required in this organization." />
  const needle = search.trim().toLowerCase()
  const rows = result.rows.filter((row) => {
    if (status === 'open' && !(row.outstandingPaise !== null && row.outstandingPaise > 0) || status === 'overdue' && !row.overdue
      || status === 'settled' && row.outstandingPaise !== 0 || status === 'uninvoiced' && row.outstandingPaise !== null) return false
    return !needle || [row.booking.customer, row.booking.title, row.reference, row.invoice ? invoiceReference(row.invoice) : ''].some((text) => text.toLowerCase().includes(needle))
  })
  const customers = [...new Map(result.rows.map((row) => [row.customerKey, row.booking])).entries()]
  const selectedRows = result.rows.filter((row) => row.customerKey === customerKey)
  const selectedBookings = new Set(selectedRows.map((row) => row.booking.id))
  const selectedPayments = data.payments.filter((payment) => selectedBookings.has(payment.bookingId) && payment.status !== 'recorded')
  const selectedInvoices = data.invoices.filter((invoice) => selectedBookings.has(invoice.bookingId))
  const liveCustomerId = selectedRows[0]?.booking.customerId
  const columns: TableColumn<ReceivableRow>[] = [
    { id: 'customer', label: 'Customer / booking', render: (row) => <div className="max-w-64 whitespace-normal"><p className="font-medium">{row.booking.customer}</p><p className="mt-1 text-xs text-muted">{row.booking.title} · {row.reference}</p></div> },
    { id: 'invoice', label: 'Invoice / due date', render: (row) => row.invoice ? <div><Link className="rounded-sm font-medium underline underline-offset-4" to={'/live/finance?view=invoices&invoice=' + encodeURIComponent(row.invoice.id)}>{invoiceReference(row.invoice)}</Link><p className="mt-1 text-xs text-muted">{invoiceLabels[row.invoice.status]} · {row.invoice.dueDate}</p></div> : 'Not invoiced' },
    { id: 'verified', label: 'Verified receipts', align: 'right', render: (row) => money(row.verifiedPaise) },
    { id: 'pending', label: 'Pending review', align: 'right', render: (row) => money(row.pendingPaise) },
    { id: 'outstanding', label: 'Invoice outstanding', align: 'right', render: (row) => row.outstandingPaise === null ? 'Not issued' : <div>{money(row.outstandingPaise)}{row.overdue && <p className="mt-1"><Badge tone="attention">Overdue</Badge></p>}</div> },
    { id: 'history', label: 'History', render: (row) => <button type="button" onClick={() => { setCustomerKey(row.customerKey); setHistoryView(true) }} className="min-h-11 rounded-sm font-medium underline underline-offset-4" aria-label={'Financial history for ' + row.booking.customer}>View history</button> },
  ]
  const paymentColumns: TableColumn<DemoPayment>[] = [
    { id: 'receipt', label: 'Payment / method', render: (payment) => <div><Link className="rounded-sm underline underline-offset-4" to={'/live/finance?view=payments&status=all&payment=' + encodeURIComponent(payment.id)}>{paymentReference(payment)}</Link><p className="mt-1 text-xs text-muted">{paymentLabels[payment.method]} · {payment.date}</p><p className="mt-1 max-w-44 whitespace-normal break-words text-xs text-muted">{payment.reference || 'Cash receipt'}</p></div> },
    { id: 'amount', label: 'Amount', align: 'right', render: (payment) => money(payment.amountPaise) },
    { id: 'status', label: 'Status', render: (payment) => <PaymentStatusBadge status={payment.status} /> },
    { id: 'review', label: 'Reviewer / reason', render: (payment) => payment.decision ? <div className="max-w-64 whitespace-normal break-words"><ActorLabel actor={payment.decision.by} /><p className="mt-1 text-xs text-muted">{payment.decision.reason || 'No note provided'}</p></div> : 'Awaiting independent review' },
  ]
  return <div className="space-y-5">
    <WorkspaceNav label="Receivables views" items={[{ label: 'Outstanding balances', active: !historyView, onSelect: () => setHistoryView(false) }, { label: 'Customer history', active: historyView, onSelect: () => setHistoryView(true) }]} />
    {!historyView && <>
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Browser demo issued invoice receivables"><MetricCard label="Issued invoice value" value={money(result.issuedPaise)} description="Issued documents only; not recognized revenue" /><MetricCard label="Verified against issued" value={money(result.verifiedPaise)} description="Verified receipts linked through the booking" /><MetricCard label="Outstanding receivables" value={money(result.outstandingPaise)} description="Issued value less verified receipts" /><MetricCard label="Overdue receivables" value={money(result.overduePaise)} description={'Unpaid issued invoices due before ' + todayDate()} /></dl>
    <SectionCard appearance="section" title="Receivables and booking balances" description="One active invoice per booking. Only verified receipts reduce outstanding; pending and rejected payments do not. Drafts and uninvoiced bookings are excluded from receivable KPIs.">
      <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><TextField id="receivables-search" name="search" label="Search balances" type="search" placeholder="Customer, booking or invoice" value={search} onChange={(event) => setSearch(event.target.value)} /><SelectField id="receivables-status" name="balanceStatus" label="Balance status" value={status} onChange={(event) => setStatus(event.target.value as BalanceFilter)}><option value="all">All bookings</option><option value="open">Issued · outstanding</option><option value="overdue">Issued · overdue</option><option value="settled">Issued · settled</option><option value="uninvoiced">Not yet issued</option></SelectField></div>
        <p role="status" className="text-xs text-muted">{rows.length} bookings shown. KPIs cover every issued invoice in this organization.</p>
        {rows.length ? <DataTable caption="Demo invoice receivables by booking" rows={rows} columns={columns} rowKey={(row) => row.booking.id} /> : <DataState kind="empty" title="No matching balances" description="Change the filters, or wait for Sales bookings and Accounts invoice preparation." />}
      </div>
    </SectionCard>
    </>}
    {historyView && <SectionCard appearance="section" title="Customer financial history" description="Browser-demo financial records only. Customers are grouped by real customer ID; free-text legacy bookings stay separate even when their names match.">
      <div className="space-y-5"><SelectField id="history-customer" name="customer" label="Customer / legacy booking" value={customerKey} onChange={(event) => setCustomerKey(event.target.value)}><option value="">Choose a customer history</option>{customerKey && !customers.some(([key]) => key === customerKey) && <option value={customerKey} disabled>History unavailable in this organization</option>}{customers.map(([key, booking]) => <option key={key} value={key}>{booking.customer} · {booking.customerId || 'Free-text ' + bookingReference(booking)}</option>)}</SelectField>
        {customerKey && !selectedRows.length && <DataState kind="empty" title="Customer history unavailable" description="No matching financial records exist in this organization." />}
        {!customerKey && <DataState kind="empty" title="Choose a customer" description="Select a customer above or open history from a booking balance." />}
        {!!selectedRows.length && <div ref={details} tabIndex={-1} className="space-y-5 rounded-md focus-visible:outline-2 focus-visible:outline-focus" aria-label="Selected customer financial history">
          <p className="text-sm font-medium">{selectedRows[0]!.booking.customer} · {selectedRows.length} booking(s)</p>
          <dl className="grid gap-4 text-sm sm:grid-cols-3"><div><dt className="text-xs text-muted">Booking value</dt><dd className="mt-1">{money(selectedRows.reduce((sum, row) => sum + row.booking.amountPaise, 0))}</dd></div><div><dt className="text-xs text-muted">Verified receipts · all bookings</dt><dd className="mt-1">{money(selectedRows.reduce((sum, row) => sum + row.verifiedPaise, 0))}</dd></div><div><dt className="text-xs text-muted">Issued invoice outstanding</dt><dd className="mt-1">{money(selectedRows.reduce((sum, row) => sum + (row.outstandingPaise ?? 0), 0))}</dd></div></dl>
          {liveCustomerId && hasPermission(identity, 'customers', 'read') && <Link to={'/live/crm/' + encodeURIComponent(liveCustomerId)} className="inline-flex min-h-11 items-center rounded-sm text-sm underline underline-offset-4">Open live customer profile · separate Django data</Link>}
          <div className="space-y-3"><h3 className="text-sm font-semibold">Invoice documents</h3>{selectedInvoices.length ? <ul className="divide-y divide-line rounded-md border border-line px-4">{selectedInvoices.map((invoice) => <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><Link className="rounded-sm underline underline-offset-4" to={'/live/finance?view=invoices&invoice=' + encodeURIComponent(invoice.id)}>{invoiceReference(invoice)}</Link><span>{invoiceLabels[invoice.status]} · {money(invoice.amountPaise)} · Due {invoice.dueDate}</span></li>)}</ul> : <p className="text-sm text-muted">No invoice documents for this customer.</p>}</div>
          <div className="space-y-3"><h3 className="text-sm font-semibold">Submitted payment history</h3>{selectedPayments.length ? <DataTable caption="Selected customer submitted demo payments" rows={selectedPayments} columns={paymentColumns} rowKey={(payment) => payment.id} /> : <p className="text-sm text-muted">No submitted payments. Sales receipts that have not been submitted are excluded.</p>}</div>
        </div>}
      </div>
    </SectionCard>}
  </div>
}
