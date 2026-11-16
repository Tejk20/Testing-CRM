import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { DataState } from '@/components/ui/DataState.tsx'
import { apiClient } from '@/config/api.ts'
import { createDjangoAuthService } from './service.ts'
import { createDjangoSession } from './session.ts'
import { SessionContext, useLiveSession } from './context.ts'

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session] = useState(() => createDjangoSession(createDjangoAuthService(apiClient), apiClient))
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible' && session.getSnapshot().identity) void session.refreshIdentity().catch(() => {})
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, 60000)
    return () => { window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); window.clearInterval(timer) }
  }, [session])
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}
export function RequireLiveSession() {
  const { session, identity, accessStatus, accessError, accessRevision } = useLiveSession()
  const location = useLocation()
  const navigate = useNavigate()
  if (!identity) return <Navigate to="/connect/login" state={{ from: location.pathname + location.search }} replace />
  const ready = accessStatus === 'ready'
  return <>
    {!ready && <div className="mx-auto max-w-xl space-y-4 px-6 py-16"><DataState kind={accessStatus === 'checking' ? 'loading' : 'error'} title={accessStatus === 'checking' ? 'Checking your access' : 'Access check unavailable'} description={accessError ?? 'Confirming your current organization, role and permissions with Django.'} onRetry={accessStatus === 'error' ? () => { void session.refreshIdentity().catch(() => {}) } : undefined} /><button type="button" className="min-h-11 rounded-sm text-sm font-medium underline underline-offset-4" onClick={() => { session.signOut(); navigate('/connect/login', { replace: true, state: null }) }}>Sign out locally</button></div>}
    <div hidden={!ready}><Outlet key={accessRevision} /></div>
  </>
}
