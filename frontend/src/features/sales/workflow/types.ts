export type PaymentMethod = 'cash' | 'upi' | 'online'
export type BookingStatus = 'awaiting-payment' | 'payment-recorded' | 'pending-accounts'
export type BookingValues = { customer: string; title: string; amount: string; date: string; notes: string }
export type PaymentValues = { bookingId: string; amount: string; method: string; date: string; reference: string; notes: string }

export type DemoBooking = {
  id: string
  customer: string
  title: string
  amountPaise: number
  date: string
  notes: string
  createdAt: string
  createdBy: string
}
export type DemoPayment = {
  id: string
  bookingId: string
  amountPaise: number
  method: PaymentMethod
  date: string
  reference: string
  notes: string
  createdAt: string
  createdBy: string
  status: 'recorded' | 'pending-accounts'
  submittedAt: string | null
  submittedBy: string | null
}
export type DemoSalesData = {
  version: 1
  organizationId: string
  bookings: DemoBooking[]
  payments: DemoPayment[]
}
export type DemoSalesSnapshot = {
  data: DemoSalesData | null
  error: string | null
}
