import { Badge } from '@/components/ui/Badge.tsx'
import { DataState } from '@/components/ui/DataState.tsx'
import { DataTable, type TableColumn } from '@/components/ui/DataTable.tsx'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { formatCurrency } from '@/lib/format.ts'
import { useDemoSales } from './context.ts'
import { bookingReference, paymentLabels } from './model.ts'
import type { DemoPayment } from './types.ts'

export function PendingAccountsQueue() {
  const { data, error, store } = useDemoSales()
  const pending = data?.payments.filter((payment) => payment.status === 'pending-accounts') ?? []
  const columns: TableColumn<DemoPayment>[] = [
    { id: 'booking', label: 'Booking / customer', render: (payment) => {
      const booking = data?.bookings.find((item) => item.id === payment.bookingId)
      return <div className="max-w-64 whitespace-normal"><p className="font-medium">{booking?.title}</p><p className="mt-1 text-xs text-muted">{booking?.customer} · {booking && bookingReference(booking)}</p></div>
    } },
    { id: 'amount', label: 'Recorded amount (INR)', align: 'right', render: (payment) => formatCurrency(payment.amountPaise / 100, 'INR', 2) },
    { id: 'method', label: 'Method / reference', render: (payment) => <div><p>{paymentLabels[payment.method]}</p><p className="mt-1 max-w-48 break-words whitespace-normal text-xs text-muted">{payment.reference || 'Cash receipt'}</p></div> },
    { id: 'date', label: 'Payment date', render: (payment) => payment.date },
    { id: 'notes', label: 'Notes', render: (payment) => <span className="block max-w-52 whitespace-normal break-words">{payment.notes || '—'}</span> },
    { id: 'status', label: 'Status', render: () => <Badge tone="attention">Pending Accounts</Badge> },
  ]
  return <SectionCard title="Pending Accounts queue" description="Submitted demo payments awaiting a later verification step." action={<Badge tone="attention">{pending.length} pending</Badge>}>
    {error ? <DataState kind="error" title="Local queue unavailable" description={error} onRetry={store.reload} />
      : !pending.length ? <DataState kind="empty" title="No pending submissions" description="Record a payment and submit it from the Sales workspace to add it here." />
        : <><p className="mb-3 text-xs leading-5 text-muted">Read-only queue. Verification, rejection and CEO reporting are not implemented in this phase.</p><DataTable caption="Organization-scoped demo payments pending Accounts. No funds have been verified." rows={pending} columns={columns} rowKey={(payment) => payment.id} /></>}
  </SectionCard>
}
