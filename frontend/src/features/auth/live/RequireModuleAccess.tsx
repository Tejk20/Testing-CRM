import { Navigate, useLocation } from 'react-router'
import type { ReactNode } from 'react'
import type { ModulePath } from '@/config/routes.ts'
import { useLiveSession } from './context.ts'
import { canAccessModule } from './moduleAccess.ts'

type Props = {
  module: ModulePath
  children: ReactNode
}

export function RequireModuleAccess({ module, children }: Props) {
  const { identity } = useLiveSession()
  const location = useLocation()

  if (!identity) {
    return <Navigate to="/connect/login" replace />
  }

  if (!canAccessModule(identity, module)) {
    return (
      <div className="mx-auto max-w-xl px-6 py-16">
        <h1 className="text-2xl font-semibold text-ink">
          Access restricted
        </h1>
        <p className="mt-3 text-sm text-muted">
          You don't have permission to access this workspace.
        </p>
        <p className="mt-2 text-xs text-muted">
          Requested page: {location.pathname}
        </p>
      </div>
    )
  }

  return <>{children}</>
}