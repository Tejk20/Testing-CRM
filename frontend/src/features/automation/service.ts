import type { ApiClient } from '../../lib/api/client.ts'
import { isRecord, unwrapDjango } from '../../lib/api/django.ts'
import { ApiError } from '../../lib/api/errors.ts'

export type MailStatus = { connected: boolean; configuration_ready: boolean; send_enabled: boolean; address: string | null; reason: string; last_synced_at: string | null; send_quota?: { limit: number; used: number; remaining: number; next_available_at: string | null } }
export type InboxItem = { id: string; subject: string; from: string; read: boolean; received_at: string }
export type MailContent = InboxItem & { body: string; to: string }
export type Delivery = { id: string; state: string; message_id: string | null; error_code: string | null; recipient?: string | null; created_at?: string }
export type Draft = { id: string; to: string; subject: string; body: string; delivery: Delivery | null }

/** Only a rejected request plus an owned, matching draft with no reservation proves no send. */
export function rejectedBeforeSend(cause: unknown, draft: Draft, expectedId: string): boolean {
  return cause instanceof ApiError && cause.status === 400 && draft.id === expectedId && draft.delivery === null
}
export type WorkItem = { id: string; name?: string; contact_name?: string; title?: string; status?: string; due_at?: string }
export type Section = { available: boolean; count?: number; pending?: number; overdue?: number; pending_verification?: number; pending_approval?: number; items?: WorkItem[] }
export type Workspace = { role: string; scope: string; sections: Record<string, Section>; unavailable_sources: string[] }
export type Template = { key: string; label: string; record_type: string }

export function objectResponse<T>(payload: unknown): T {
  const data = unwrapDjango(payload)
  if (!isRecord(data)) throw new ApiError('invalid-response', 'Invalid automation response.')
  return data as T
}

export function deliveryResponse(payload: unknown): Delivery {
  const data = objectResponse<Record<string, unknown>>(payload)
  if (typeof data.id !== 'string' || !['processing', 'sent', 'failed', 'uncertain'].includes(String(data.state))
    || (data.state === 'sent' && (typeof data.message_id !== 'string' || !/^[a-zA-Z0-9]{1,256}$/.test(data.message_id)))) {
    throw new ApiError('invalid-response', 'No valid Gmail send confirmation was received. Check send history; do not resend.')
  }
  return data as Delivery
}

export function createAutomationService(client: ApiClient) {
  const base = '/api/v1/integrations/automation/'
  function get<T>(path: string, signal?: AbortSignal) {
    return client.request({ path: base + path, method: 'GET' }, objectResponse<T>, { signal })
  }
  function post<T>(path: string, json: object = {}) {
    return client.request({ path: base + path, method: 'POST', json, timeoutMs: 120000 }, objectResponse<T>)
  }
  const idPath = (id: string) => {
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)) throw new ApiError('invalid-request', 'Invalid mailbox identifier.')
    return id
  }
  return {
    workspace: (signal?: AbortSignal) => get<Workspace>('workspace/', signal),
    templates: (signal?: AbortSignal) => get<{ templates: Template[] }>('email-templates/', signal),
    templateDraft: (template_key: string, record_id: string) => post<{ to: string; subject: string; body: string }>('email-drafts/', { template_key, record_id }),
    status: (signal?: AbortSignal) => get<MailStatus>('mailbox-status/', signal),
    inbox: (signal?: AbortSignal) => get<{ items: InboxItem[]; count: number }>('mail/messages/', signal),
    detail: (id: string) => get<MailContent>('mail/messages/' + idPath(id) + '/'),
    read: (id: string) => post('mail/messages/' + idPath(id) + '/read/'),
    sync: (full = false) => post('mail/sync/', { full }),
    connect: () => post<{ authorization_url: string; state: string }>('mail/oauth/start/'),
    complete: (state: string, code: string) => post<MailStatus>('mail/oauth/complete/', { state, code }),
    disconnect: () => post<MailStatus>('mail/disconnect/'),
    save: (draft: { to: string; subject: string; body: string; reply_to_id?: string }) => post<Draft>('mail/drafts/', draft),
    draft: (id: string) => get<Draft>('mail/drafts/' + idPath(id) + '/'),
    preview: (id: string, key: string) => post('mail/drafts/' + idPath(id) + '/send/', { idempotency_key: key, dry_run: true }),
    send: (id: string, key: string) => client.request({ path: base + 'mail/drafts/' + idPath(id) + '/send/', method: 'POST',
      json: { idempotency_key: key, dry_run: false, confirm_send: true }, timeoutMs: 120000 }, deliveryResponse),
    history: (signal?: AbortSignal) => get<{ items: Delivery[] }>('mail/deliveries/', signal),
    reconcile: (id: string) => client.request({ path: base + 'mail/deliveries/' + idPath(id) + '/reconcile/', method: 'POST', json: {}, timeoutMs: 120000 }, deliveryResponse),
  }
}

export function oauthAuthorizationUrl(value: string, expectedState: string): string {
  const url = new URL(value)
  if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth'
    || url.searchParams.get('state') !== expectedState || url.username || url.password) throw new Error('Invalid authorization destination.')
  return url.href
}

export function isOAuthReply(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, origin: string, popup: Window | null, state: string) {
  return Boolean(popup && state && event.origin === origin && event.source === popup && isRecord(event.data)
    && event.data.type === 'snatcho-mail-oauth' && event.data.state === state
    && (typeof event.data.code === 'string' || typeof event.data.error === 'string'))
}
