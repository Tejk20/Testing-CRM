import { createContext, useContext, useSyncExternalStore } from 'react'
import type { createDjangoSession } from './session.ts'

export type Session = ReturnType<typeof createDjangoSession>
export const SessionContext = createContext<Session | null>(null)
export function useLiveSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error('SessionProvider is required.')
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot)
  return { session, ...snapshot }
}
