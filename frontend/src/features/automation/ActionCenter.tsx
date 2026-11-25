import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { SectionCard } from '@/components/ui/SectionCard.tsx'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { djangoErrorMessage } from '@/lib/api/django.ts'
import { createActionService, type ActionOverview } from './actionService.ts'

const button = 'min-h-10 rounded-md border border-line px-3 text-sm disabled:opacity-50'
const field = 'w-full rounded-md border border-line bg-surface p-2 text-ink'
const sectionRoutes: Record<string, string> = {
  customers: '/live/crm', sales: '/live/sales', accounts: '/live/finance', operations: '/live/operations',
  analytics: '/live/analytics', reports: '/live/reports', automation: '/live/automation', marketing: '/live/marketing-performance',
  excel_campaign: '/live/excel-email-campaign', administration: '/live/settings',
}
const noticeLabels: Record<string, string> = { assigned: 'Task assigned', escalated: 'Overdue escalation', assignment_required: 'Assignment needed' }

export function ActionCenter({ collapsible = false, section }: { collapsible?: boolean; section?: string } = {}) {
  const { identity } = useLiveSession()
  return <ActionCenterBody collapsible={collapsible} section={section} key={identity?.user.id + ':' + identity?.organization.id + ':' + (section ?? '')} />
}

function ActionCenterBody({ collapsible, section }: { collapsible: boolean; section?: string }) {
  const { session, identity } = useLiveSession()
  const assignedOnly = section !== undefined
  const ceoSectionView = assignedOnly && identity?.role === 'ceo'
  const { hash } = useLocation()
  const openSectionTasks = assignedOnly && hash === '#section-tasks'
  useEffect(() => {
    if (openSectionTasks) document.getElementById('section-tasks')?.scrollIntoView()
  }, [openSectionTasks, section])
  const api = useMemo(() => createActionService(session.client), [session])
  const [data, setData] = useState<ActionOverview | null>(null)
  const [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false), [showClosed, setShowClosed] = useState(false)
  const [title, setTitle] = useState(''), [department, setDepartment] = useState('')
  const [due, setDue] = useState(''), [assignee, setAssignee] = useState('')
  const [audit, setAudit] = useState<string[]>([])
  const mutationKey = useRef<string | null>(null), locked = useRef(false), alive = useRef(true)
  const controller = useRef<AbortController | null>(null)
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const value = await (section ? api.section(section, signal) : api.overview(signal))
      if (!signal?.aborted && alive.current) { setData(value); setError('') }
    } catch (cause) {
      if (!signal?.aborted && alive.current) setData(null)
      throw cause
    }
  }, [api, section])
  useEffect(() => {
    alive.current = true
    const abort = new AbortController(); controller.current = abort
    void load(abort.signal).catch((cause: unknown) => { if (!abort.signal.aborted) setError(djangoErrorMessage(cause)) })
    const timer = window.setInterval(() => { void load(abort.signal).catch((cause: unknown) => { if (!abort.signal.aborted) setError(djangoErrorMessage(cause)) }) }, 30000)
    return () => { alive.current = false; abort.abort(); window.clearInterval(timer) }
  }, [load])
  async function action(work: () => Promise<void>) {
    if (locked.current) return
    locked.current = true; setBusy(true); setError(''); setNotice('')
    try { await work(); await load(controller.current?.signal) }
    catch (cause) { if (alive.current) setError(djangoErrorMessage(cause)) }
    finally { locked.current = false; if (alive.current) setBusy(false) }
  }
  const canManage = !assignedOnly && (data?.can_manage ?? false)
  const employeesFor = (section: string) => {
    const role = data?.departments.find((item) => item.key === section)?.assignee_role
    return data?.employees.filter((employee) => employee.role === role || employee.role === 'ceo' || employee.role === 'admin') ?? []
  }
  const choices = employeesFor(department)
  return <SectionCard disclosure={collapsible ? { contentId: assignedOnly ? 'section-tasks' : 'ceo-action-center', initiallyOpen: openSectionTasks } : undefined} title={ceoSectionView ? 'Tasks for this section' : assignedOnly ? 'My assigned tasks' : 'Assign and track tasks'} description={ceoSectionView ? 'See the tasks for this section. Manage assignments from the CEO dashboard.' : assignedOnly ? 'See the work assigned to you and mark it complete here.' : 'Create tasks for departments, assign them to employees, and track their progress.'}
    action={<button type="button" className={button} disabled={busy} onClick={() => { void action(async () => { if (canManage) await api.run() }) }}>{canManage || ceoSectionView ? 'Refresh tasks' : 'Refresh my tasks'}</button>}>
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm">{error}</p>}{notice && <p role="status" className="text-sm">{notice}</p>}
      {!data && !error && <p className="text-sm">Loading your action list…</p>}
      {data && <>
        {canManage && <form className="space-y-3 rounded border border-line p-3" onSubmit={(event) => {
          event.preventDefault()
          void action(async () => {
            mutationKey.current ??= crypto.randomUUID()
            await api.create({ title: title.trim(), department, due_at: new Date(due).toISOString(), assigned_to_id: assignee || null, idempotency_key: mutationKey.current })
            if (alive.current) { setTitle(''); setDue(''); setDepartment(''); setAssignee(''); mutationKey.current = null; setNotice(assignee ? 'Task saved in the selected section and added to the employee’s task list.' : 'Task saved in the selected section. Choose an employee to add it to their task list.') }
          })
        }}><h3 className="font-semibold">Add a task</h3>
          <label className="block text-sm">What needs to be done?<input className={field} required maxLength={240} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} /></label>
          <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm">CRM section<select required className={field} value={department} disabled={busy} onChange={(event) => { setDepartment(event.target.value); setAssignee('') }}><option value="">Choose a section</option>{data.departments.map(({key, label}) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="text-sm">Assign to<select className={field} value={assignee} disabled={busy || !department} onChange={(event) => setAssignee(event.target.value)}><option value="">Unassigned</option>{choices.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
            <label className="text-sm">Due date & time<input className={field} type="datetime-local" required value={due} disabled={busy} onChange={(event) => setDue(event.target.value)} /></label></div>
          <button className={button} disabled={busy || !title.trim() || !department || !due}>Save task</button>
        </form>}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">{Object.entries(data.counts).filter(([key]) => !assignedOnly || ['open', 'today', 'overdue'].includes(key)).map(([key, value]) => <div className="rounded border border-line p-3" key={key}><dt className="text-xs capitalize text-muted">{key === 'today' ? 'Due today' : key}</dt><dd className="mt-1 text-xl font-semibold">{value}</dd></div>)}</dl>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} />Include closed tasks</label>
        <ul className="space-y-3">{data.items.filter((task) => showClosed || task.state === 'open').map((task) => <li key={task.id} className="space-y-2 rounded border border-line p-3">
          <p className="font-medium">{task.title}{task.escalated && task.state === 'open' ? ' · Needs attention' : ''}</p>
          <p className="text-xs text-muted">{task.section_label ?? task.department} · {task.assigned_to_name ?? 'Unassigned'} · {new Date(task.due_at).toLocaleString()} · {task.state}</p>
          {task.source === 'enquiry' && task.details && <p className="whitespace-pre-wrap break-words text-sm text-ink-soft">{task.details}</p>}
          <div className="flex flex-wrap items-center gap-3">
            {canManage && sectionRoutes[task.department] && <Link className="text-sm underline" to={sectionRoutes[task.department] + '#section-tasks'}>Open section</Link>}
            {task.prospect_id && <Link className="text-sm underline" to={'/live/sales/prospects/' + task.prospect_id}>Open source prospect</Link>}
            {task.source === 'sales_followup' && <p className="text-xs text-muted">Assignment and completion follow the original Sales follow-up.</p>}
            {task.source === 'sales_followup' && task.state === 'open' && identity?.role === 'sales' && task.assigned_to_id === identity.user.id && <button type="button" className={button} disabled={busy} onClick={() => { if (window.confirm('Mark this Sales follow-up completed? This updates the original CRM record.')) void action(async () => { await api.completeFollowup(task) }) }}>Complete follow-up</button>}
            {(task.source === 'manual' || task.source === 'enquiry') && task.state === 'open' && <>
              {canManage && <label className="text-sm">Assign to<select aria-label={'Assignee for ' + task.title} className={field} value={task.assigned_to_id ?? ''} disabled={busy} onChange={(event) => { void action(async () => { await api.update(task, 'assign', event.target.value || null) }) }}><option value="">Unassigned</option>{employeesFor(task.department).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}
              {!ceoSectionView && <button type="button" className={button} disabled={busy} onClick={() => { void action(async () => { await api.update(task, 'complete') }) }}>Mark task complete</button>}
            </>}
            {canManage && task.source === 'manual' && <button type="button" className="text-sm text-red-600 underline dark:text-red-400" disabled={busy} onClick={() => {
              if (window.confirm(`Delete "${task.title}"? It will be removed from the assigned employee's list.`)) {
                void action(async () => {
                  await api.update(task, 'delete')
                  if (alive.current) { setAudit([]); setNotice('Task deleted.') }
                })
              }
            }}>Delete task</button>}
            <button type="button" className="text-sm underline" disabled={busy} onClick={() => { void action(async () => { const result = await api.history(task.id); if (alive.current) setAudit(result.items.map((entry) => new Date(entry.created_at).toLocaleString() + ' · ' + entry.code.replaceAll('_', ' '))) }) }}>Activity history</button>
          </div>
        </li>)}</ul>
        {!data.items.some((task) => showClosed || task.state === 'open') && <p className="text-sm text-muted">{ceoSectionView ? 'No tasks for this section in this view.' : assignedOnly ? 'No tasks assigned to you in this section.' : 'No tasks in this view. New due follow-ups will appear automatically.'}</p>}
        {audit.length > 0 && <ol aria-label="Task activity history" className="space-y-1 rounded border border-line p-3 text-sm">{audit.map((line, index) => <li key={index}>{line}</li>)}</ol>}
        <section className="space-y-2"><h3 className="font-semibold">My notifications · {data.unread} unread</h3><ul className="space-y-2">{data.notifications.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line p-2 text-sm"><span>{noticeLabels[item.kind] ?? item.kind} · {item.title}</span>{!item.read && <button type="button" disabled={busy} className="underline" onClick={() => { void action(async () => { await api.read(item.id) }) }}>Mark read</button>}</li>)}</ul></section>
      </>}
    </div>
  </SectionCard>
}
