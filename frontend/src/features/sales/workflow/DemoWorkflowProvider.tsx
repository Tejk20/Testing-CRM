import { useEffect, useMemo, type ReactNode } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { DemoSalesContext } from './context.ts'
import { createDemoSalesStore, demoStorageKey } from './store.ts'
import { runBrowserExclusive } from '@/lib/browser/data.ts'

export function DemoWorkflowProvider({ children }: { children: ReactNode }) {
  const { session, identity } = useLiveSession()
  const organizationId = identity?.organization.id ?? ''
  const store = useMemo(() => createDemoSalesStore({
    organizationId,
    getIdentity: () => session.getSnapshot().accessStatus === 'ready' ? session.getSnapshot().identity : null,
    storage: {
      getItem: (key) => window.localStorage.getItem(key),
      setItem: (key, value) => window.localStorage.setItem(key, value),
    },
    exclusive: (operation) => runBrowserExclusive(demoStorageKey(organizationId), operation),
  }), [organizationId, session])
  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === store.key || event.key === null) store.reload()
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [store])
  return <DemoSalesContext.Provider value={store}>{children}</DemoSalesContext.Provider>
}
