import type { ApiClient } from '../../lib/api/client.ts'
import { objectResponse } from './service.ts'

export type ActionTask = { id: string; title: string; department: string; section_label?: string; details?: string; state: string; due_at: string; assigned_to_id: string | null; assigned_to_name: string | null; escalated: boolean; source: string; source_id: string | null; prospect_id: string | null; version: number; close_reason: string }
export type ActionOverview = { can_manage: boolean; counts: Record<string, number>; departments: { key: string; label: string; assignee_role: string; open: number; overdue: number }[]; items: ActionTask[]; employees: { id: string; name: string; role: string }[]; notifications: { id: string; title: string; kind: string; read: boolean }[]; unread: number; last_run_at: string | null; escalate_after_hours: number }
export type NewAction = { title: string; department: string; due_at: string; assigned_to_id: string | null; idempotency_key: string }

export function createActionService(client: ApiClient) {
  const base = '/api/v1/integrations/automation/action-center/'
  const post = <T>(path: string, json: object) => client.request({ path: base + path, method: 'POST', json }, objectResponse<T>)
  return {
    overview: (signal?: AbortSignal) => client.request({ path: base, method: 'GET' }, objectResponse<ActionOverview>, { signal }),
    assigned: (signal?: AbortSignal) => client.request({ path: base + 'mine/', method: 'GET' }, objectResponse<ActionOverview>, { signal }),
    section: (key: string, signal?: AbortSignal) => client.request({ path: base + 'sections/' + encodeURIComponent(key) + '/', method: 'GET' }, objectResponse<ActionOverview>, { signal }),
    run: () => post('run/', {}),
    create: (input: NewAction) => post<ActionTask>('tasks/', input),
    update: (task: ActionTask, operation: 'complete' | 'assign' | 'delete', assigned_to_id?: string | null) => post<ActionTask>('tasks/' + encodeURIComponent(task.id) + '/', { operation, version: task.version, ...(operation === 'assign' ? { assigned_to_id: assigned_to_id ?? null } : {}) }),
    completeFollowup: (task: ActionTask) => client.request({ path: '/api/v1/followups/' + encodeURIComponent(task.source_id ?? '') + '/complete/', method: 'POST', json: {} }, objectResponse<unknown>),
    read: (id: string) => post('notices/' + encodeURIComponent(id) + '/read/', {}),
    history: (id: string) => client.request({ path: base + 'tasks/' + encodeURIComponent(id) + '/history/', method: 'GET' }, objectResponse<{ items: { version: number; code: string; created_at: string }[] }>),
  }
}
