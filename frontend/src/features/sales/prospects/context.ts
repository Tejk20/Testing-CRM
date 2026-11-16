import { createContext, useContext, useSyncExternalStore } from 'react'
import { useLiveSession } from '../../auth/live/context.ts'
import { canReadJourney, type createJourneyStore } from './journey.ts'

export const JourneyContext = createContext<ReturnType<typeof createJourneyStore> | null>(null)
export function useJourney() {
  const store = useContext(JourneyContext), { identity } = useLiveSession()
  if (!store) throw new Error('JourneyProvider is required.')
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return { store, ...snapshot, data: canReadJourney(identity) && snapshot.data?.organizationId === identity?.organization.id ? snapshot.data : null }
}
