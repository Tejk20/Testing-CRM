import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { SelectField, TextField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { formatCurrency, formatNumber } from '@/lib/format.ts'
import { useDemoSales } from '../workflow/context.ts'
import { DemoWorkflowNotice } from '../workflow/DemoWorkflowNotice.tsx'
import { PendingAccountsQueue } from '../workflow/PendingAccountsQueue.tsx'
import { ActorLabel, AuditHistory } from '../workflow/AuditHistory.tsx'
import { PaymentStatusBadge } from '../workflow/PaymentStatusBadge.tsx'
import { formatWorkflowTime } from '../workflow/reviews.ts'
import { bookingReference, bookingPaymentLabels, bookingStatusLabels, bookingSummary, paymentLabels, workflowAccess } from '../workflow/model.ts'
import { workflowErrorMessage } from '../workflow/store.ts'
import type { DemoBooking, DemoPayment } from '../workflow/types.ts'
import { PaymentForm } from './PaymentForm.tsx'

const money = (paise: number) => formatCurrency(paise / 100, 'INR', 2)
export function SalesWorkflow() {
  const { identity } = useLiveSession()
  const { data, error, store } = useDemoSales()
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<keyof typeof bookingPaymentLabels | ''>('')
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get('booking'))
  const [form, setForm] = useState<{ kind: 'payment'; bookingId: string } | null>(() => {
    const bookingId = params.get('booking')
    return bookingId && params.get('recordPayment') === '1' ? { kind: 'payment', bookingId } : null
  })
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submission = useRef<AbortController | null>(null)
  const details = useRef<HTMLElement>(null)
  useEffect(() => () => submission.current?.abort(), [])
  useEffect(() => {
    if (selectedId) {
      details.current?.focus({ preventScroll: true })
      details.current?.scrollIntoView({ block: 'start' })
    }
  }, [selectedId])
  const access = identity ? workflowAccess(identity) : null
  if (!access?.sales) return <DataState kind="empty" title="Booking access restricted" description="Your role can use the live CRM links above, but does not have permission to read the booking demo." />
  if (error || !data) return <SectionCard appearance="section" title="Bookings & payments" action={<Badge tone="attention">Demo</Badge>}><DemoWorkflowNotice /><div className="mt-5"><DataState kind={error ? 'error' : 'loading'} title={error ? 'Local workflow unavailable' : 'Loading local workflow'} description={error ?? 'Reading this organization’s demo records.'} onRetry={error ? store.reload : undefined} /></div></SectionCard>

  const payments = data.payments
  const selected = data.bookings.find((booking) => booking.id === selectedId)
  const summary = selected ? bookingSummary(selected, payments) : null
  const needle = search.trim().toLowerCase()
  const rows = data.bookings.filter((booking) => (!needle || [booking.customer, booking.title, bookingReference(booking)].some((value) => value.toLowerCase().includes(needle)))
    && (!status || bookingSummary(booking, payments).paymentStatus === status))
  const pending = payments.filter((payment) => payment.status === 'pending-accounts')
  const totalRecorded = payments.filter((payment) => payment.status !== 'rejected').reduce((sum, payment) => sum + payment.amountPaise, 0)
  const openBookings = data.bookings.filter((booking) => (!booking.prospectId || !!booking.customerId) && bookingSummary(booking, payments).remainingPaise > 0)
  const bookingColumns: TableColumn<DemoBooking>[] = [
    { id: 'booking', label: 'Booking / customer', render: (booking) => <div className="max-w-64 whitespace-normal"><p className="font-medium">{booking.title}</p><p className="mt-1 text-xs text-muted">{booking.customer} · {bookingReference(booking)}</p></div> },
    { id: 'date', label: 'Booking date', render: (booking) => booking.date },
    { id: 'amount', label: 'Amount (INR)', align: 'right', render: (booking) => money(booking.amountPaise) },
    { id: 'remaining', label: 'Remaining (INR)', align: 'right', render: (booking) => money(bookingSummary(booking, payments).remainingPaise) },
    { id: 'status', label: 'Payment status', render: (booking) => {
      const { paymentStatus, status } = bookingSummary(booking, payments)
      return <div className="space-y-1">
        <Badge tone={paymentStatus === 'paid' ? 'positive' : paymentStatus === 'partial' ? 'attention' : 'neutral'}>{bookingPaymentLabels[paymentStatus]}</Badge>
        {status !== 'awaiting-payment' && <p className="text-xs text-muted">{bookingStatusLabels[status]}</p>}
      </div>
    } },
    { id: 'actions', label: 'Details', render: (booking) => <button type="button" onClick={() => { setSelectedId(booking.id); setNotice(null) }} className="min-h-10 rounded-sm font-medium underline underline-offset-4" aria-label={'Open booking ' + booking.title}>Open booking</button> },
  ]
  const paymentColumns: TableColumn<DemoPayment>[] = [
    { id: 'date', label: 'Date', render: (payment) => payment.date },
    { id: 'amount', label: 'Amount (INR)', align: 'right', render: (payment) => money(payment.amountPaise) },
    { id: 'method', label: 'Method', render: (payment) => paymentLabels[payment.method] },
    { id: 'reference', label: 'Reference / notes', render: (payment) => <div className="max-w-60 whitespace-normal break-words"><p>{payment.reference || 'Cash receipt'}</p><p className="mt-1 text-xs text-muted">{payment.notes || 'No notes'}</p></div> },
    { id: 'status', label: 'Accounts review', render: (payment) => <div className="max-w-64 space-y-2 whitespace-normal break-words"><PaymentStatusBadge status={payment.status} />{payment.decision && <><p className="text-xs text-muted"><ActorLabel actor={payment.decision.by} /> · {formatWorkflowTime(payment.decision.at)}</p>{payment.decision.reason && <p className="whitespace-pre-wrap text-xs">{payment.decision.reason}</p>}</>}</div> },
  ]
  async function submitToAccounts(bookingId: string) {
    if (submission.current) return
    const controller = new AbortController()
    submission.current = controller
    setSubmitting(true)
    setNotice(null)
    try {
      const count = await store.submitToAccounts(bookingId, { signal: controller.signal })
      if (!controller.signal.aborted) setNotice({ error: false, message: count + ' payment' + (count === 1 ? '' : 's') + ' submitted to the local Accounts queue.' })
    } catch (cause) {
      if (!controller.signal.aborted) setNotice({ error: true, message: workflowErrorMessage(cause) })
    } finally {
      if (submission.current === controller) { submission.current = null; setSubmitting(false) }
    }
  }
  async function resetDemo() {
    setSubmitting(true)
    try {
      await store.resetDemo()
      setConfirmReset(false)
      setSelectedId(null)
      setSearch('')
      setStatus('')
      setNotice({ error: false, message: 'Demo bookings, payments, invoices and review history cleared.' })
    } catch (cause) {
      setNotice({ error: true, message: workflowErrorMessage(cause) })
    } finally {
      setSubmitting(false)
    }
  }
  function paymentSaved(payment: DemoPayment) {
    setForm(null); setSelectedId(payment.bookingId)
    setNotice({ error: false, message: payment.status === 'pending-accounts'
      ? 'Payment saved and submitted to Accounts for review.'
      : 'Payment recorded locally. Review it and submit to Accounts when ready.' })
  }
  if (form?.kind === 'payment' && access.record && (!form.bookingId || openBookings.some((booking) => booking.id === form.bookingId))) return <div className="space-y-6"><button type="button" onClick={() => setForm(null)} className="min-h-11 rounded-sm text-sm font-medium underline">Back to bookings</button><DemoWorkflowNotice /><PaymentForm key={form.bookingId} bookingId={form.bookingId} canSubmit={access.submit} onSaved={paymentSaved} onCancel={() => setForm(null)} /></div>
  return <div className="space-y-6">
    <SectionCard appearance="section" title={selectedId ? 'Booking details' : 'Booking register'} description="Create bookings, record receipts and hand off new payments for Accounts review." action={<Badge tone="attention">Demo workflow</Badge>}>
      <div className="space-y-5">
        <DemoWorkflowNotice />
        {notice && <FormNotice kind={notice.error ? 'error' : 'info'} focusOnMount>{notice.message}</FormNotice>}
        {selectedId && <button type="button" disabled={submitting} onClick={() => setSelectedId(null)} className="min-h-11 rounded-sm text-sm font-medium underline">Back to booking register</button>}
        {!selectedId && <>
        <div className="flex flex-wrap items-center gap-3">
          {access.create && <Link to="/live/sales/bookings/new" className="inline-flex min-h-11 items-center rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand">Create booking</Link>}
          {access.record && <button type="button" disabled={!openBookings.length || submitting} onClick={() => { setForm({ kind: 'payment', bookingId: '' }); setNotice(null) }} className="min-h-11 rounded-md border border-line px-4 py-2.5 text-sm font-medium disabled:opacity-40">Record payment</button>}
          {access.accounts && <Link to="/live/finance" className="min-h-10 rounded-sm px-1 py-2 text-sm font-medium underline underline-offset-4">Open Accounts queue</Link>}
          {identity?.role === 'ceo' && data.bookings.length > 0 && !confirmReset && <button type="button" disabled={submitting} onClick={() => setConfirmReset(true)} className="min-h-11 rounded-md border border-line px-4 text-sm font-medium">Reset demo records</button>}
          {!access.create && !access.record && <p className="text-sm text-muted">Read-only access. Creating bookings or recording payments requires deal write permissions.</p>}
        </div>
        {confirmReset && <div className="space-y-2 rounded-md border border-line p-3">
          <p className="text-sm">Clear this organization’s browser-only bookings, payments, invoices and review history?</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={submitting} onClick={() => void resetDemo()} className="min-h-11 px-2 text-sm font-medium text-danger">Clear demo records</button>
            <button type="button" disabled={submitting} onClick={() => setConfirmReset(false)} className="min-h-11 px-2 text-sm underline">Cancel reset</button>
          </div>
        </div>}
        <dl className="grid gap-5 border-y border-line py-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Local demo workflow totals">
          {[['Bookings', formatNumber(data.bookings.length)], ['Payments recorded', formatNumber(payments.length)], ['Pending Accounts', formatNumber(pending.length)], ['Active receipt amount', money(totalRecorded)]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="mt-2 text-xl font-semibold tabular-nums">{value}</dd></div>)}
        </dl>
        <p className="text-xs text-muted">Active receipt amount excludes rejected receipts; pending receipts are not verified funds or live revenue.</p>
        <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_220px_auto]">
          <TextField id="booking-search" name="search" type="search" label="Search bookings" placeholder="Customer, title or booking reference" value={search} onChange={(event) => setSearch(event.target.value)} />
          <SelectField id="booking-status" name="status" label="Payment status" value={status} onChange={(event) => setStatus(event.target.value as keyof typeof bookingPaymentLabels | '')}><option value="">All statuses</option>{Object.entries(bookingPaymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
          <button type="button" disabled={!search && !status} onClick={() => { setSearch(''); setStatus('') }} className="min-h-11 rounded-md border border-line px-3 py-2.5 text-sm font-medium disabled:opacity-40">Reset filters</button>
        </div>
        <p role="status" className="text-xs text-muted">{rows.length} of {data.bookings.length} bookings shown. Totals cover all local records.</p>
        {rows.length ? <DataTable caption="Local demo bookings in INR" rows={rows} columns={bookingColumns} rowKey={(booking) => booking.id} />
          : <DataState kind="empty" title={data.bookings.length ? 'No matching bookings' : 'No bookings yet'} description={data.bookings.length ? 'Change the search or reset the status filter.' : access.create ? 'Create a booking to start recording demo payments.' : 'No local bookings have been created for this organization.'} />}
        </>}
        {selectedId && !selected && <DataState kind="empty" title="Booking unavailable" description="The requested booking is unavailable in this organization. Return to the register to choose another booking." />}
        {selected && summary && <section ref={details} tabIndex={-1} aria-labelledby="booking-details-title" className="scroll-mt-5 space-y-4 rounded-lg border border-line bg-canvas p-4 sm:p-5">
          <div><p className="text-xs text-muted">{bookingReference(selected)} · {selected.date}</p><h3 id="booking-details-title" className="mt-1 font-semibold">{selected.title}</h3><p className="mt-1 text-sm text-muted">{selected.customer}</p></div>
          {selected.customerId && identity && hasPermission(identity, 'customers', 'read') ? <Link to={'/live/sales/customers/' + encodeURIComponent(selected.customerId)} className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium underline underline-offset-4">Open linked live customer</Link> : <p className="text-xs text-muted">{selected.customerId ? 'Live customer link requires customer-read permission.' : selected.prospectId ? 'Confirmed prospect booking · link a live customer before payment.' : 'Free-text demo customer · no Django customer link'}</p>}
          {selected.prospectId && identity && hasPermission(identity, 'leads', 'read') && <div className="flex flex-wrap gap-4 text-sm"><Link className="inline-flex min-h-11 items-center rounded-sm underline" to={'/live/sales/prospects/' + selected.prospectId}>Open originating prospect</Link>{!selected.customerId && access.record && hasPermission(identity, 'leads', 'update') && hasPermission(identity, 'customers', 'read') && <Link className="inline-flex min-h-11 items-center rounded-sm font-medium underline" to={'/live/sales/prospects/' + selected.prospectId + '/convert?booking=' + encodeURIComponent(selected.id)}>Create/link customer before payment</Link>}</div>}
          <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4"><div><dt className="text-xs text-muted">Booking amount</dt><dd className="mt-1 font-medium">{money(selected.amountPaise)}</dd></div><div><dt className="text-xs text-muted">Active receipts</dt><dd className="mt-1 font-medium">{money(summary.recordedPaise)}</dd></div><div><dt className="text-xs text-muted">Demo-verified amount</dt><dd className="mt-1 font-medium">{money(summary.verifiedPaise)}</dd></div><div><dt className="text-xs text-muted">Balance still to record</dt><dd className="mt-1 font-medium">{money(summary.remainingPaise)}</dd></div></dl>
          {!!summary.rejected.length && <p className="text-sm text-muted">Rejected receipts remain below with the Accounts reason. Their amounts are excluded from the balance; record a distinct replacement receipt if needed.</p>}
          {selected.notes && <p className="whitespace-pre-wrap break-words text-sm text-muted">{selected.notes}</p>}
          <p className="text-sm">Payment status <strong>{bookingPaymentLabels[summary.paymentStatus]}</strong></p>
          {summary.linked.length ? <DataTable caption={'Demo payments for ' + selected.title} rows={summary.linked} columns={paymentColumns} rowKey={(payment) => payment.id} /> : <p className="text-sm text-muted">No payments recorded for this booking.</p>}
          <div className="flex flex-wrap items-center gap-3">
            {access.record && <button type="button" disabled={summary.remainingPaise === 0 || submitting || (!!selected.prospectId && !selected.customerId)} onClick={() => { setForm({ kind: 'payment', bookingId: selected.id }); setNotice(null) }} className="min-h-11 rounded-md border border-line bg-paper px-4 py-2.5 text-sm font-medium disabled:opacity-40">Record payment for this booking</button>}
            {access.submit && <button type="button" disabled={!summary.unsubmitted.length || submitting} onClick={() => void submitToAccounts(selected.id)} className="min-h-11 rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand disabled:opacity-40">{submitting ? 'Submitting…' : 'Submit to Accounts'}</button>}
            <p className="text-xs text-muted">{summary.unsubmitted.length ? summary.unsubmitted.length + ' new payment(s) ready to submit. Earlier submissions will not be repeated.' : 'No new receipts to send. Receipts marked Awaiting review are already with Accounts.'}</p>
          </div>
          <AuditHistory data={data} bookingId={selected.id} />
        </section>}
      </div>
    </SectionCard>
    {!selectedId && <PendingAccountsQueue />}
  </div>
}
