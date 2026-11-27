import { Badge } from '@/components/ui/Badge.tsx'
import { paymentStatusLabels } from './model.ts'
import type { PaymentStatus } from './types.ts'

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={status === 'verified' ? 'positive' : status === 'rejected' ? 'negative' : status === 'pending-accounts' ? 'attention' : 'neutral'}>{status === 'pending-accounts' ? 'Awaiting review' : paymentStatusLabels[status]}</Badge>
}
