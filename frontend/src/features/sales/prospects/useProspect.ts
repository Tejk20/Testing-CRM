import { useEffect, useMemo, useState } from 'react'
import { useLiveSession } from '@/features/auth/live/context.ts'
import { hasPermission } from '@/features/auth/live/session.ts'
import { createRecordsService, type Lead } from '@/features/records/service.ts'

export function useProspect(id: string) {
  const { session, identity } = useLiveSession()
  const service = useMemo(() => createRecordsService(session.client, 'leads'), [session])
  const [attempt, setAttempt] = useState(0)
  const allowed = !!identity && hasPermission(identity, 'leads', 'read')
  const key = JSON.stringify([identity?.user.id, identity?.organization.id, identity?.permissions, id, attempt])
  const [snapshot, setSnapshot] = useState<{ key: string; data?: Lead; error?: unknown } | null>(null)
  useEffect(() => {
    if (!allowed || !id) return
    const controller = new AbortController()
    service.retrieve(id, { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setSnapshot({ key, data }) }).catch((error: unknown) => { if (!controller.signal.aborted) setSnapshot({ key, error }) })
    return () => controller.abort()
  }, [allowed, service, id, key])
  return { allowed, data: snapshot?.key === key ? snapshot.data : undefined, error: snapshot?.key === key ? snapshot.error : undefined, retry: () => setAttempt((previous) => previous + 1), service }
}
