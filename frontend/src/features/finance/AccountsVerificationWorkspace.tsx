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
import { ActorLabel, AuditHistory } from '@/features/sales/workflow/AuditHistory.tsx'
import { PaymentStatusBadge } from '@/features/sales/workflow/PaymentStatusBadge.tsx'
import { bookingReference, bookingSummary, paymentLabels, paymentReference, verificationBlock, workflowAccess } from '@/features/sales/workflow/model.ts'
import { filterReviews, formatWorkflowTime, reviewTotals, type ReviewFilters } from '@/features/sales/workflow/reviews.ts'
import type { DemoPayment, VerificationValues } from '@/features/sales/workflow/types.ts'
import { formatCurrency, formatNumber } from '@/lib/format.ts'
import { VerificationForm } from './VerificationForm.tsx'

const money = (paise: number) => formatCurrency(paise / 100, 'INR', 2)
const initialFilters: ReviewFilters = { status: 'all', search: '', method: '' }

export function AccountsVerificationWorkspace() {
  const { identity } = useLiveSession()
  const { data, error, store } = useDemoSales()
  const [params] = useSearchParams()
  const [filters, setFilters] = useState<ReviewFilters>(() => {
    const status = params.get('status')
    return { ...initialFilters, status: status && ['pending-accounts', 'verified', 'rejected', 'all'].includes(status) ? status as ReviewFilters['status'] : 'pending-accounts' }
  })
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('payment'))
  const [decision, setDecision] = useState<VerificationValues['outcome'] | null>(null)
  const [reviewStatus, setReviewStatus] = useState<VerificationValues['outcome'] | ''>('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const details = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selectedId) {
      details.current?.focus({ preventScroll: true })
      details.current?.scrollIntoView({ block: 'start' })
    }
  }, [selectedId])
  if (!identity || !workflowAccess(identity).accounts) return <DataState kind="empty" title="Payment access restricted" description="Payment read permission is required." />
  if (error || !data) return <DataState kind={error ? 'error' : 'loading'} title={error ? 'Review data unavailable' : 'Loading local reviews'} description={error ?? 'Reading saved payment submissions.'} onRetry={error ? store.reload : undefined} />
  const rows = filterReviews(data, filters)
  const totals = reviewTotals(data)
  const selected = data.payments.find((payment) => payment.id === selectedId && payment.status !== 'recorded')
  const booking = selected ? data.bookings.find((item) => item.id === selected.bookingId) : undefined
  const summary = booking ? bookingSummary(booking, data.payments) : null
  const block = selected ? verificationBlock(identity, selected) : null
  const recordedEvent = selected ? data.audit.find((event) => event.paymentId === selected.id && event.action === 'payment-recorded') : undefined
  const submittedEvent = selected ? data.audit.find((event) => event.paymentId === selected.id && event.action === 'payment-submitted') : undefined
  function changeFilters(next: Partial<ReviewFilters>) {
    setFilters((previous) => ({ ...previous, ...next }))
    setSelectedId(null); setDecision(null); setNotice(null)
  }
  function decided(payment: DemoPayment) {
    setDecision(null)
    setReviewStatus('')
    setFilters((previous) => ({ ...previous, status: 'all' }))
    setNotice(payment.status === 'verified' ? 'Demo payment approved. Sales and the audit history are updated.' : 'Demo payment rejected. Sales can see the reason and record a distinct replacement receipt.')
  }
  const columns: TableColumn<DemoPayment>[] = [
    { id: 'booking', label: 'Payment / booking', render: (payment) => {
      const linked = data.bookings.find((item) => item.id === payment.bookingId)
      return <div className="max-w-64 whitespace-normal"><p className="font-medium">{linked?.title}</p><p className="mt-1 text-xs text-muted">{linked?.customer} · {paymentReference(payment)}</p></div>
    } },
    { id: 'method', label: 'Method / reference', render: (payment) => <div className="max-w-44 whitespace-normal break-words"><p>{paymentLabels[payment.method]}</p><p className="mt-1 text-xs text-muted">{payment.reference || 'Cash receipt'}</p></div> },
    { id: 'amount', label: 'Amount (INR)', align: 'right', render: (payment) => money(payment.amountPaise) },
    { id: 'date', label: 'Payment date', render: (payment) => payment.date },
    { id: 'status', label: 'Accounts review', render: (payment) => <PaymentStatusBadge status={payment.status} /> },
    { id: 'action', label: 'Details', render: (payment) => <button type="button" disabled={busy} onClick={() => { setSelectedId(payment.id); setDecision(null); setReviewStatus(''); setNotice(null) }} className="min-h-10 rounded-sm font-medium underline underline-offset-4 disabled:opacity-40" aria-label={'Review payment ' + paymentReference(payment)}>{payment.status === 'pending-accounts' ? 'Review payment' : 'View decision'}</button> },
  ]
  return <div className="space-y-6">
    {notice && <FormNotice focusOnMount>{notice}</FormNotice>}
    {selectedId && <button type="button" disabled={busy} onClick={() => { setSelectedId(null); setDecision(null) }} className="min-h-11 rounded-sm text-sm font-medium underline disabled:opacity-40">Back to payment reviews</button>}
    {!selectedId && <><dl className="grid gap-5 border-b border-line pb-6 sm:grid-cols-2 xl:grid-cols-4" aria-label="Demo Accounts review KPIs">
      {[['Pending review', formatNumber(totals.pending)], ['Verified receipts', formatNumber(totals.verified)], ['Rejected receipts', formatNumber(totals.rejected)], ['Verified amount', money(totals.verifiedPaise)]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="mt-2 text-xl font-semibold tabular-nums">{value}</dd></div>)}
    </dl>
    <SectionCard appearance="section" title="Payment reviews" description="Review submitted receipts and inspect completed decisions. KPIs cover all submitted records." action={<Badge>{rows.length} shown</Badge>}>
      <div className="space-y-5">
        <fieldset disabled={busy} className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_200px_160px_auto]">
          <legend className="sr-only">Payment review filters</legend>
          <TextField id="review-search" name="search" label="Search payments" type="search" placeholder="Customer, booking or transaction reference" value={filters.search} onChange={(event) => changeFilters({ search: event.target.value })} />
          <SelectField id="review-status" name="status" label="Accounts review" value={filters.status} onChange={(event) => changeFilters({ status: event.target.value as ReviewFilters['status'] })}><option value="pending-accounts">Awaiting review</option><option value="verified">Verified</option><option value="rejected">Rejected</option><option value="all">All submitted</option></SelectField>
          <SelectField id="review-method" name="method" label="Payment method" value={filters.method} onChange={(event) => changeFilters({ method: event.target.value as ReviewFilters['method'] })}><option value="">All methods</option>{Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
          <button type="button" onClick={() => changeFilters(initialFilters)} disabled={!filters.search && !filters.method && filters.status === initialFilters.status} className="min-h-11 rounded-md border border-line px-3 py-2.5 text-sm font-medium disabled:opacity-40">Reset filters</button>
        </fieldset>
        <p role="status" className="text-xs text-muted">{rows.length} submitted payment{rows.length === 1 ? '' : 's'} match this view.</p>
        {rows.length ? <DataTable caption="Organization-scoped demo payment reviews" rows={rows} columns={columns} rowKey={(payment) => payment.id} />
          : <DataState kind="empty" title="No payments in this view" description="Change the filters or wait for Sales to submit a payment." />}
      </div>
    </SectionCard></>}
    {selectedId && !selected && <DataState kind="empty" title="Payment unavailable" description="The requested submission is unavailable in this organization. Choose a submitted payment from the list." />}
    {selected && booking && summary && <div ref={details} tabIndex={-1} className="scroll-mt-5 rounded-lg focus-visible:outline-2 focus-visible:outline-focus" aria-label="Selected payment details"><SectionCard appearance="section" title={'Payment details · ' + paymentReference(selected)} description={booking.title} action={<PaymentStatusBadge status={selected.status} />}>
      <div className="space-y-5">
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-label="Payment information" className="space-y-3 rounded-md border border-line p-4">
            <h3 className="text-sm font-semibold">Payment information</h3>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-muted">Receipt amount</dt><dd className="mt-1 font-semibold">{money(selected.amountPaise)}</dd></div>
              <div><dt className="text-xs text-muted">Method / payment date</dt><dd className="mt-1">{paymentLabels[selected.method]} · {selected.date}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs text-muted">Transaction reference</dt><dd className="mt-1 break-all">{selected.reference || 'Cash receipt'}</dd></div>
              <div><dt className="text-xs text-muted">Recorded by</dt><dd className="mt-1">{recordedEvent ? <ActorLabel actor={recordedEvent.by} /> : selected.createdBy}</dd><dd className="mt-1 text-xs text-muted">{formatWorkflowTime(selected.createdAt)}</dd></div>
              <div><dt className="text-xs text-muted">Submitted by</dt><dd className="mt-1">{submittedEvent ? <ActorLabel actor={submittedEvent.by} /> : selected.submittedBy}</dd><dd className="mt-1 text-xs text-muted">{formatWorkflowTime(selected.submittedAt!)}</dd></div>
            </dl>
            {selected.notes && <p className="whitespace-pre-wrap break-words text-sm text-ink-soft">{selected.notes}</p>}
          </section>
          <section aria-label="Linked booking" className="space-y-3 rounded-md border border-line p-4">
            <h3 className="text-sm font-semibold">Linked booking</h3>
            <p className="text-sm font-medium">{booking.title}</p><p className="text-sm text-muted">{booking.customer}</p>
            <p className="text-xs text-muted">{bookingReference(booking)} · {booking.date}</p>
            <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted">Booking amount</dt><dd className="mt-1">{money(booking.amountPaise)}</dd></div><div><dt className="text-xs text-muted">Verified payments</dt><dd className="mt-1">{money(summary.verifiedPaise)}</dd></div><div><dt className="text-xs text-muted">Amount still to verify</dt><dd className="mt-1">{money(booking.amountPaise - summary.verifiedPaise)}</dd></div><div><dt className="text-xs text-muted">Booking payment status</dt><dd className="mt-1">{summary.verifiedPaise === booking.amountPaise ? 'Fully verified' : summary.verifiedPaise > 0 ? 'Partially verified' : 'Awaiting verification'}</dd></div></dl>
            {booking.notes && <p className="whitespace-pre-wrap break-words text-sm text-ink-soft">{booking.notes}</p>}
          </section>
        </div>
        {selected.decision && <section aria-label="Decision metadata" className="space-y-2 rounded-md border border-line bg-canvas p-4 text-sm"><h3 className="font-semibold">Decision recorded</h3><p><ActorLabel actor={selected.decision.by} /> · <time dateTime={selected.decision.at}>{formatWorkflowTime(selected.decision.at)}</time></p><p className="text-xs text-muted">{selected.decision.outcome === 'rejected' ? 'Rejection reason' : 'Decision note'}</p><p className="whitespace-pre-wrap break-words">{selected.decision.reason || 'No note provided.'}</p></section>}
        {decision ? <VerificationForm key={selected.id + decision} payment={selected} outcome={decision} onDone={decided} onCancel={() => setDecision(null)} onBusy={setBusy} />
          : selected.status === 'pending-accounts' && (block ? <FormNotice>{block}</FormNotice> : <div className="flex flex-wrap items-end gap-3">
            <SelectField id="payment-review-decision" label="Update review status" value={reviewStatus} onChange={(event) => setReviewStatus(event.target.value as typeof reviewStatus)}>
              <option value="">Awaiting review</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </SelectField>
            <button type="button" disabled={!reviewStatus} onClick={() => { if (reviewStatus) setDecision(reviewStatus) }} className="min-h-11 rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand disabled:opacity-40">Continue</button>
          </div>)}
        <AuditHistory data={data} bookingId={booking.id} paymentId={selected.id} />
      </div>
    </SectionCard></div>}
  </div>
}
