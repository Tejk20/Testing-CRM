import { useEffect, useMemo, useState } from 'react'
import { SelectField } from '@/components/forms/FormField.tsx'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { djangoErrorMessage, type DjangoPage } from '@/lib/api/django.ts'
import { createRecordsService, type Customer } from './service.ts'

/** Pages and selected records are fetched through the authenticated tenant-scoped API. */
export function CustomerPicker({ id, value, onChange, error, required = false, name = 'customer' }: {
  id: string; value: string; onChange: (customer: Customer | null) => void; error?: string; required?: boolean; name?: string
}) {
  const { session, identity } = useLiveSession()
  const allowed = !!identity && hasPermission(identity, 'customers', 'read')
  const service = useMemo(() => createRecordsService(session.client, 'customers'), [session])
  const [page, setPage] = useState(1)
  const [attempt, setAttempt] = useState(0)
  const scope = JSON.stringify([identity?.user.id, identity?.organization.id, allowed])
  const key = JSON.stringify([scope, page, attempt])
  const selectedKey = JSON.stringify([scope, value, attempt])
  const [snapshot, setSnapshot] = useState<{ key: string; data?: DjangoPage<Customer>; error?: unknown } | null>(null)
  const [selectedSnapshot, setSelectedSnapshot] = useState<{ key: string; data?: Customer; error?: unknown } | null>(null)
  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    service.list(page, '', { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setSnapshot({ key, data })
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, error: cause }) })
    return () => controller.abort()
  }, [allowed, service, page, key])
  useEffect(() => {
    if (!allowed || !value) return
    const controller = new AbortController()
    service.retrieve(value, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setSelectedSnapshot({ key: selectedKey, data })
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setSelectedSnapshot({ key: selectedKey, error: cause }) })
    return () => controller.abort()
  }, [allowed, service, value, selectedKey])
  if (!allowed) return <p className="text-sm text-muted">Customer selection requires customer-read access.</p>
  const current = snapshot?.key === key ? snapshot : null
  const selected = selectedSnapshot?.key === selectedKey ? selectedSnapshot : null
  const items = [...(current?.data?.results ?? [])]
  if (selected?.data && !items.some((item) => item.id === selected.data!.id)) items.unshift(selected.data)
  const failure = current?.error ?? selected?.error
  return <div className="min-w-0 space-y-2" aria-busy={!current || (!!value && !selected)}>
    <SelectField id={id} name={name} label="Customer (Django)" value={value} required={required} error={error} disabled={!current} onChange={(event) => onChange(items.find((customer) => customer.id === event.target.value) ?? null)}>
      <option value="">{required ? 'Choose a customer' : 'No linked customer'}</option>
      {value && !items.some((item) => item.id === value) && <option value={value} disabled>{selected?.error ? 'Linked customer unavailable' : 'Loading linked customer…'}</option>}
      {items.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}{customer.company_name ? ' · ' + customer.company_name : ''} · {customer.id}</option>)}
    </SelectField>
    {!current && <p role="status" className="text-xs text-muted">Loading this organization’s customers…</p>}
    {failure != null && <FormNotice kind="error"><p>{djangoErrorMessage(failure)}</p><button type="button" onClick={() => setAttempt((previous) => previous + 1)} className="min-h-10 rounded-sm font-medium underline underline-offset-4">Retry customers</button></FormNotice>}
    {current?.data && <div className="flex flex-wrap items-center gap-3 text-xs text-muted"><span>Page {page} · {current.data.count} customers</span><button type="button" disabled={!current.data.previous} onClick={() => setPage((previous) => previous - 1)} className="min-h-10 rounded-sm underline underline-offset-4 disabled:opacity-40">Previous customers</button><button type="button" disabled={!current.data.next} onClick={() => setPage((previous) => previous + 1)} className="min-h-10 rounded-sm underline underline-offset-4 disabled:opacity-40">Next customers</button></div>}
    {current?.data?.count === 0 && <p className="text-xs text-muted">No customers found. Create one in CRM if your role permits it.</p>}
  </div>
}
