import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { DataState } from '@/components/ui/DataState.tsx'
import { SelectField } from '@/components/forms/FormField.tsx'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { createRecordsService } from '@/features/records/service.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { DemoWorkflowNotice } from '../workflow/DemoWorkflowNotice.tsx'
import { useDemoSales } from '../workflow/context.ts'
import { workflowAccess } from '../workflow/model.ts'
import { useProspect } from '../prospects/useProspect.ts'
import { BookingForm } from './BookingForm.tsx'

export function BookingCreatePage() {
  const [params] = useSearchParams(), { identity, session } = useLiveSession(), { store } = useDemoSales(), navigate = useNavigate()
  const prospectId = params.get('prospect') ?? '', prospect = useProspect(prospectId)
  const service = useMemo(() => createRecordsService(session.client, 'leads'), [session])
  const [source, setSource] = useState('prospect')
  const permitted = identity && workflowAccess(identity).create
  return <PageFrame title="Create booking" description="A full-page booking flow. Financial records remain in this organization’s browser demo." showStageNote={false} width="full"><div className="space-y-6"><Link className="inline-flex min-h-11 items-center rounded-sm text-sm underline" to={prospectId ? '/live/sales/prospects/' + encodeURIComponent(prospectId) : '/live/sales/bookings'}>Back to {prospectId ? 'prospect' : 'bookings'}</Link><DemoWorkflowNotice />
    {!permitted ? <DataState kind="empty" title="Booking creation restricted" description="Deal create/read permissions are required." /> : prospectId ? !prospect.allowed ? <DataState kind="empty" title="Prospect access restricted" description="Prospect-read permission is required." /> : prospect.error ? <DataState kind="error" title="Prospect unavailable" description={djangoErrorMessage(prospect.error)} onRetry={prospect.retry} /> : !prospect.data ? <DataState kind="loading" title="Loading selected prospect" description="Reading its actual Django record." /> : <BookingForm key={prospectId} prospect={prospect.data} onCancel={() => navigate('/live/sales/prospects/' + prospectId)} onCreate={async (values, id, options) => { const current = await service.retrieve(prospectId, options); return store.createBooking({ ...values, prospectId: current.id, customer: current.name, customerId: current.customer }, id, options) }} onSaved={(booking, recordPayment) => navigate('/live/sales/prospects/' + prospectId + '/convert?booking=' + encodeURIComponent(booking.id) + (recordPayment ? '&recordPayment=1' : ''))} /> : <>
      <div className="max-w-lg"><SelectField id="booking-origin" label="Booking source" value={source} onChange={(event) => setSource(event.target.value)}><option value="prospect">Select a live prospect (recommended)</option><option value="legacy">Existing customer / free-text demo booking</option></SelectField></div>
      {source === 'prospect' ? identity && hasPermission(identity, 'leads', 'read') ? <div className="space-y-3"><p className="text-sm text-muted">Choose a live prospect in Prospect Master, then select Create booking on its detail page.</p><Link to="/live/sales/prospects" className="inline-flex min-h-11 items-center rounded-md bg-forest px-4 text-sm font-medium text-on-brand">Choose prospect</Link></div> : <DataState kind="empty" title="Prospect access unavailable" description="Choose the existing customer flow only if your permissions allow it." /> : <BookingForm onCancel={() => navigate('/live/sales/bookings')} onSaved={(booking, recordPayment) => navigate('/live/sales/bookings?booking=' + encodeURIComponent(booking.id) + (recordPayment ? '&recordPayment=1' : ''))} />}
    </>}
  </div></PageFrame>
}
