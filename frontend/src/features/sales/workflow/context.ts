import { createContext, useContext, useSyncExternalStore } from 'react'
import type { createDemoSalesStore } from './store.ts'

export type DemoSalesStore = ReturnType<typeof createDemoSalesStore>
export const DemoSalesContext = createContext<DemoSalesStore | null>(null)
export function useDemoSales() {
  const store = useContext(DemoSalesContext)
  if (!store) throw new Error('DemoWorkflowProvider is required.')
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  return { store, ...snapshot }
}
