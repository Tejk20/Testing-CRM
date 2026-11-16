import type { ApiClient, ServiceRequestOptions } from '../../../lib/api/client.ts'
import { ApiError } from '../../../lib/api/errors.ts'
import { combineAbortSignals, throwIfAborted } from '../../../lib/browser/abort.ts'
import type { DjangoAuthService, Identity, LiveLoginInput, LiveRegistrationInput, Tokens } from './types.ts'

export type SessionSnapshot = { identity: Identity | null; accessStatus: 'ready' | 'checking' | 'error'; accessError: string | null; accessRevision: number }
export function hasPermission(identity: Identity, resource: string, action: string): boolean {
  return ['*:*', resource + ':*', '*:' + action, resource + ':' + action]
    .some((permission) => identity.permissions.includes(permission))
}

/** Memory only. Reload and local sign-out discard both tokens; no backend logout endpoint exists. */
export function createDjangoSession(auth: DjangoAuthService, transport: ApiClient) {
  let snapshot: SessionSnapshot = { identity: null, accessStatus: 'ready', accessError: null, accessRevision: 0 }
  let tokens: Tokens | null = null
  let revision = 0
  let identityRequest = 0
  let lifetime = new AbortController()
  let refreshing: Promise<void> | null = null
  let checking: Promise<void> | null = null
  const listeners = new Set<() => void>()
  const publish = () => listeners.forEach((listener) => listener())
  function acceptIdentity(identity: Identity, expected: number, requestId: number) {
    if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
    if (requestId !== identityRequest) return
    const previous = snapshot.identity
    if (previous && (previous.user.id !== identity.user.id || previous.organization.id !== identity.organization.id)) {
      clear()
      throw new ApiError('invalid-response', 'The account context changed. Sign in again.')
    }
    const changed = !previous || previous.role !== identity.role || JSON.stringify([...previous.permissions].sort()) !== JSON.stringify([...identity.permissions].sort())
    snapshot = { identity, accessStatus: 'ready', accessError: null, accessRevision: snapshot.accessRevision + Number(changed) }
    publish()
  }
  function markChecking() {
    const requestId = ++identityRequest
    snapshot = { ...snapshot, accessStatus: 'checking', accessError: null }
    publish()
    return requestId
  }
  function clear() {
    revision++
    identityRequest++
    lifetime.abort()
    lifetime = new AbortController()
    tokens = null
    refreshing = null
    checking = null
    snapshot = { identity: null, accessStatus: 'ready', accessError: null, accessRevision: snapshot.accessRevision + 1 }
    publish()
  }
  async function establish(value: Tokens, expected: number, options?: ServiceRequestOptions) {
    const requestId = ++identityRequest
    const identity = await auth.me(value.access, options)
    throwIfAborted(options?.signal)
    if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
    tokens = value
    acceptIdentity(identity, expected, requestId)
  }
  async function refresh(expected: number) {
    if (!refreshing) {
      const current = tokens
      if (!current) throw new ApiError('http', 'Sign-in required.', { status: 401 })
      const requestId = markChecking()
      const operation = auth.refresh(current.refresh, { signal: lifetime.signal }).then(async (value) => {
        if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
        tokens = value
        const identity = await auth.me(value.access, { signal: lifetime.signal })
        acceptIdentity(identity, expected, requestId)
      }).catch((cause: unknown) => {
        // An uncertain refresh cannot be replayed safely with rotating tokens.
        if (revision === expected) clear()
        throw cause
      })
      refreshing = operation
      void operation.finally(() => { if (refreshing === operation) refreshing = null }).catch(() => {})
    }
    return refreshing
  }
  function refreshIdentity(): Promise<void> {
    if (checking) return checking
    if (refreshing) return refreshing
    if (!tokens || !snapshot.identity) return Promise.reject(new ApiError('http', 'Sign-in required.', { status: 401 }))
    const expected = revision
    const current = tokens
    const requestId = markChecking()
    const operation = auth.me(current.access, { signal: lifetime.signal }).then((identity) => {
      acceptIdentity(identity, expected, requestId)
    }).catch(async (cause: unknown) => {
      if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
      if (requestId !== identityRequest) return
      if (cause instanceof ApiError && cause.status === 401) { await refresh(expected); return }
      snapshot = { ...snapshot, accessStatus: 'error', accessError: 'Your current access could not be confirmed. Retry the check or sign out.' }
      publish()
      throw cause
    })
    checking = operation
    void operation.finally(() => { if (checking === operation) checking = null }).catch(() => {})
    return operation
  }
  const client: ApiClient = {
    async request(request, decode, options = {}) {
      if (!tokens || !snapshot.identity) throw new ApiError('http', 'Sign-in required.', { status: 401 })
      if (snapshot.accessStatus !== 'ready') throw new ApiError('invalid-request', 'Confirm your current access before continuing.')
      const expected = revision
      const originalAccess = tokens.access
      const joined = combineAbortSignals(options.signal ? [options.signal, lifetime.signal] : [lifetime.signal])
      const signal = joined.signal
      const send = () => {
        throwIfAborted(signal)
        if (revision !== expected || !tokens) throw new DOMException('Session changed.', 'AbortError')
        const headers = new Headers(request.headers)
        headers.set('Authorization', 'Bearer ' + tokens.access)
        return transport.request({ ...request, headers }, decode, { signal })
      }
      try {
        return await send()
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 403 && !signal.aborted && revision === expected) {
          await refreshIdentity().catch(() => {})
          throw cause
        }
        if (!(cause instanceof ApiError) || cause.status !== 401 || signal.aborted) throw cause
        // A mutation is never replayed. Require sign-in again rather than implying it was saved.
        if (request.method !== 'GET') {
          if (revision === expected) clear()
          throw cause
        }
        if (tokens?.access === originalAccess) await refresh(expected)
        throwIfAborted(signal)
        try { return await send() } catch (retryCause) {
          if (retryCause instanceof ApiError && retryCause.status === 401 && revision === expected) clear()
          throw retryCause
        }
      } finally { joined.dispose() }
    },
  }
  return {
    client,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    signOut: clear,
    refreshIdentity,
    async signIn(input: LiveLoginInput, options?: ServiceRequestOptions) {
      clear()
      const expected = revision
      const result = await auth.login(input, options)
      throwIfAborted(options?.signal)
      if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
      if (result.requires_org_selection) return result
      await establish(result.tokens, expected, options)
      return { requires_org_selection: false as const }
    },
    async register(input: LiveRegistrationInput, options?: ServiceRequestOptions) {
      clear()
      const expected = revision
      const result = await auth.register(input, options)
      // Registration already created an organization. Never suggest registering again if /me fails.
      try {
        await establish(result.tokens, expected, options)
        return { organization: result.organization, connected: true }
      } catch (cause) {
        if (revision === expected) clear()
        throwIfAborted(options?.signal)
        if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
        return { organization: result.organization, connected: false }
      }
    },
  }
}
