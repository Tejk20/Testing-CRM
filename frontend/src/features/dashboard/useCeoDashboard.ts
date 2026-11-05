import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceScope } from '@/config/workspace.ts'
import type { CeoDashboardData, CeoDashboardService } from './types.ts'

type DashboardSnapshot = {
  requestKey: string
  service: CeoDashboardService
  data: CeoDashboardData | null
  failed: boolean
}

export function useCeoDashboard(service: CeoDashboardService, scope: WorkspaceScope, verticalId: string | null) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  const requestKey = JSON.stringify([scope.workspaceId, scope.companyId, verticalId, attempt])

  useEffect(() => {
    const controller = new AbortController()
    Promise.resolve().then(() => {
      controller.signal.throwIfAborted()
      return service.load({ workspaceId: scope.workspaceId, companyId: scope.companyId, verticalId: verticalId ?? undefined }, { signal: controller.signal })
    })
      .then((data) => {
        if (controller.signal.aborted) return
        if (data.workspace.workspaceId !== scope.workspaceId || data.workspace.companyId !== scope.companyId || data.selectedVerticalId !== verticalId) {
          throw new Error('The dashboard response does not match the requested workspace and filter.')
        }
        setSnapshot({ requestKey, service, data, failed: false })
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshot((previous) => ({ requestKey, service, data: previous?.data ?? null, failed: true }))
      })

    return () => {
      controller.abort()
    }
  }, [service, scope.workspaceId, scope.companyId, verticalId, requestKey])

  const data = snapshot?.data?.workspace.workspaceId === scope.workspaceId && snapshot.data.workspace.companyId === scope.companyId
    ? snapshot.data : null
  const status = snapshot?.requestKey !== requestKey || snapshot.service !== service
    ? 'loading' : snapshot.failed ? 'error' : 'success'
  return { status, data, retry }
}
