import { useCallback, useEffect, useState } from 'react'
import type { WorkspaceScope } from '@/config/workspace.ts'
import { throwIfAborted } from '@/lib/browser/abort.ts'
import { toServiceError, type ServiceError } from '@/lib/api/errors.ts'
import { assertDashboardScope } from './services/dashboardResponse.ts'
import type { CeoDashboardData, CeoDashboardService } from './types.ts'

type DashboardSnapshot = {
  requestKey: string
  service: CeoDashboardService
  data: CeoDashboardData | null
  error: ServiceError | null
}

export function useCeoDashboard(service: CeoDashboardService, scope: WorkspaceScope, verticalId: string | null) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  const requestKey = JSON.stringify([scope.workspaceId, scope.companyId, verticalId, attempt])

  useEffect(() => {
    const controller = new AbortController()
    const query = { workspaceId: scope.workspaceId, companyId: scope.companyId, verticalId: verticalId ?? undefined }
    Promise.resolve().then(() => {
      throwIfAborted(controller.signal)
      return service.load(query, { signal: controller.signal })
    })
      .then((data) => {
        if (controller.signal.aborted) return
        assertDashboardScope(data, query)
        setSnapshot({ requestKey, service, data, error: null })
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setSnapshot((previous) => ({ requestKey, service, data: previous?.data ?? null, error: toServiceError(cause) }))
      })

    return () => {
      controller.abort()
    }
  }, [service, scope.workspaceId, scope.companyId, verticalId, requestKey])

  const data = snapshot?.data?.workspace.workspaceId === scope.workspaceId && snapshot.data.workspace.companyId === scope.companyId
    ? snapshot.data : null
  const status = snapshot?.requestKey !== requestKey || snapshot.service !== service
    ? 'loading' : snapshot.error ? 'error' : 'success'
  const error = status === 'error' ? snapshot?.error ?? null : null
  return { status, data, error, retry }
}
