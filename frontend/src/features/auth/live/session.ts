import type { ApiClient, ServiceRequestOptions } from '../../../lib/api/client.ts'
import { ApiError } from '../../../lib/api/errors.ts'
import type { DjangoAuthService, Identity, LiveLoginInput, LiveRegistrationInput, Tokens } from './types.ts'

export type SessionSnapshot = { identity: Identity | null }
export function hasPermission(identity: Identity, resource: string, action: string): boolean {
  return ['*:*', resource + ':*', '*:' + action, resource + ':' + action]
    .some((permission) => identity.permissions.includes(permission))
}

/** Memory only. Reload and local sign-out discard both tokens; no backend logout endpoint exists. */
export function createDjangoSession(auth: DjangoAuthService, transport: ApiClient) {
  let snapshot: SessionSnapshot = { identity: null }
  let tokens: Tokens | null = null
  let revision = 0
  let lifetime = new AbortController()
  let refreshing: Promise<void> | null = null
  const listeners = new Set<() => void>()
  function clear() {
    revision++
    lifetime.abort()
    lifetime = new AbortController()
    tokens = null
    refreshing = null
    snapshot = { identity: null }
    listeners.forEach((listener) => listener())
  }
  async function establish(value: Tokens, expected: number, options?: ServiceRequestOptions) {
    const identity = await auth.me(value.access, options)
    options?.signal?.throwIfAborted()
    if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
    tokens = value
    snapshot = { identity }
    listeners.forEach((listener) => listener())
  }
  async function refresh(expected: number) {
    if (!refreshing) {
      const current = tokens
      if (!current) throw new ApiError('http', 'Sign-in required.', { status: 401 })
      const operation = auth.refresh(current.refresh, { signal: lifetime.signal }).then((value) => {
        if (revision !== expected) throw new DOMException('Session changed.', 'AbortError')
        tokens = value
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
  const client: ApiClient = {
    async request(request, decode, options = {}) {
      if (!tokens || !snapshot.identity) throw new ApiError('http', 'Sign-in required.', { status: 401 })
      const expected = revision
      const originalAccess = tokens.access
      const signal = options.signal ? AbortSignal.any([options.signal, lifetime.signal]) : lifetime.signal
      const send = () => {
        signal.throwIfAborted()
        if (revision !== expected || !tokens) throw new DOMException('Session changed.', 'AbortError')
        const headers = new Headers(request.headers)
        headers.set('Authorization', 'Bearer ' + tokens.access)
        return transport.request({ ...request, headers }, decode, { signal })
      }
      try {
        return await send()
      } catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 401 || signal.aborted) throw cause
        // A mutation is never replayed. Require sign-in again rather than implying it was saved.
        if (request.method !== 'GET') {
          if (revision === expected) clear()
          throw cause
        }
        if (tokens?.access === originalAccess) await refresh(expected)
        signal.throwIfAborted()
        try { return await send() } catch (retryCause) {
          if (retryCause instanceof ApiError && retryCause.status === 401 && revision === expected) clear()
          throw retryCause
        }
      }
    },
  }
  return {
    client,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    signOut: clear,
    async signIn(input: LiveLoginInput, options?: ServiceRequestOptions) {
      clear()
      const expected = revision
      const result = await auth.login(input, options)
      options?.signal?.throwIfAborted()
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
        options?.signal?.throwIfAborted()
        if (cause instanceof DOMException && cause.name === 'AbortError') throw cause
        return { organization: result.organization, connected: false }
      }
    },
  }
}
