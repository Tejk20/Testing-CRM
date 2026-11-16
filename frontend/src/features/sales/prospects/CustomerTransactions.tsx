import { Link } from 'react-router'
import { Badge } from '@/components/ui/Badge.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { formatCurrency } from '@/lib/format.ts'
import { bookingReference, bookingStatusLabels, bookingSummary, paymentLabels, paymentReference } from '../workflow/model.ts'
import { PaymentStatusBadge } from '../workflow/PaymentStatusBadge.tsx'
import type { DemoPayment } from '../workflow/types.ts'
import type { customerTransactions } from './selectors.ts'

type Transactions = NonNullable<ReturnType<typeof customerTransactions>>
const money = (paise: number) => formatCurrency(paise / 100, 'INR', 2)

/** Receives only the permission/tenant-filtered customer projection, never an organization ledger. */
export function CustomerTransactionHistory({ transactions }: { transactions: Transactions }) {
  const { bookings, payments, outstandingPaise } = transactions
  const columns: TableColumn<DemoPayment>[] = [
    { id: 'booking', label: 'Payment / booking', render: (payment) => <div>
      <p>{paymentReference(payment)}</p>
      <Link className="inline-flex min-h-11 items-center rounded-sm underline" to={'/live/sales/bookings?booking=' + encodeURIComponent(payment.bookingId)}>
        {bookings.find((booking) => booking.id === payment.bookingId)?.title ?? payment.bookingId}
      </Link>
    </div> },
    { id: 'date', label: 'Date', render: (payment) => payment.date },
    { id: 'method', label: 'Method / reference / notes', render: (payment) => <div className="max-w-64 whitespace-normal break-words">
      <p>{paymentLabels[payment.method]}</p>
      <p className="mt-1 text-xs text-muted">{payment.reference || 'Cash receipt'}</p>
      {payment.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-muted">{payment.notes}</p>}
    </div> },
    { id: 'amount', label: 'Amount', align: 'right', render: (payment) => money(payment.amountPaise) },
    { id: 'status', label: 'Status', render: (payment) => <div className="max-w-64 whitespace-normal break-words">
      <PaymentStatusBadge status={payment.status} />
      {payment.decision?.reason && <p className="mt-2 text-xs text-muted">{payment.decision.reason}</p>}
    </div> },
  ]
  return <div className="space-y-5">
    <p className="text-sm">Demo booking value awaiting verification: {money(outstandingPaise)}</p>
    {bookings.length ? <ul className="space-y-3">{bookings.map((booking) => <li key={booking.id} className="flex flex-wrap items-center gap-3 text-sm">
      <Link className="inline-flex min-h-11 items-center rounded-sm underline" to={'/live/sales/bookings?booking=' + encodeURIComponent(booking.id)}>
        {bookingReference(booking)} · {booking.title} · {money(booking.amountPaise)}
      </Link>
      <Badge>{bookingStatusLabels[bookingSummary(booking, payments).status]}</Badge>
    </li>)}</ul> : <p className="text-sm text-muted">No browser-demo bookings for this customer ID. Legacy name-only bookings are not assumed to belong to this customer.</p>}
    {payments.length ? <DataTable caption="Customer browser-demo payments" rows={payments} columns={columns} rowKey={(payment) => payment.id} /> : <p className="text-sm text-muted">No demo receipts for these bookings.</p>}
  </div>
}
