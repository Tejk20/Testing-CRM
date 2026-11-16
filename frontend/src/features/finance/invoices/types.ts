import type { DemoActor } from '../../sales/workflow/types.ts'

export type InvoiceStatus = 'draft' | 'prepared' | 'issued' | 'cancelled'
export type InvoiceAction = 'created' | 'updated' | 'prepared' | 'returned' | 'issued' | 'cancelled'
export type InvoiceValues = { bookingId: string; date: string; dueDate: string; notes: string }
export type InvoiceEvent = {
  sequence: number
  action: InvoiceAction
  from: InvoiceStatus | null
  to: InvoiceStatus
  at: string
  by: DemoActor
  reason: string
  values: InvoiceValues
}
export type DemoInvoice = InvoiceValues & { id: string; amountPaise: number; status: InvoiceStatus; history: InvoiceEvent[] }
export type InvoiceTransition = Exclude<InvoiceAction, 'created' | 'updated'>
