import { Badge } from '@/components/ui/Badge.tsx'
import { paymentStatusLabels } from './model.ts'
import type { PaymentStatus } from './types.ts'

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <Badge tone={status === 'verified' ? 'positive' : status === 'rejected' ? 'negative' : status === 'pending-accounts' ? 'attention' : 'neutral'}>{paymentStatusLabels[status]}</Badge>
}
