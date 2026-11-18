import { useEffect, useMemo, type ReactNode } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { createJourneyStore } from './journey.ts'
import { JourneyContext } from './context.ts'

export function JourneyProvider({ children }: { children: ReactNode }) {
  const { session, identity } = useLiveSession()
  const store = useMemo(() => createJourneyStore({ organizationId: identity?.organization.id ?? '',
    getIdentity: () => session.getSnapshot().accessStatus === 'ready' ? session.getSnapshot().identity : null,
    storage: { getItem: (key) => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) },
  }), [session, identity?.organization.id])
  useEffect(() => { const update = (event: StorageEvent) => { if (event.key === store.key || event.key === null) store.reload() }; window.addEventListener('storage', update); return () => window.removeEventListener('storage', update) }, [store])
  return <JourneyContext.Provider value={store}>{children}</JourneyContext.Provider>
}
