import { useState, type ReactNode } from 'react'
import { Navigate, Outlet } from 'react-router'
import { apiClient } from '@/config/api.ts'
import { createDjangoAuthService } from './service.ts'
import { createDjangoSession } from './session.ts'
import { SessionContext, useLiveSession } from './context.ts'

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session] = useState(() => createDjangoSession(createDjangoAuthService(apiClient), apiClient))
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}
export function RequireLiveSession() {
  const { identity } = useLiveSession()
  return identity ? <Outlet /> : <Navigate to="/connect/login" replace />
}
