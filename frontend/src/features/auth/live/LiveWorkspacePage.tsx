import { Navigate } from 'react-router'
import { LiveCeoDashboard } from '@/features/dashboard/live/LiveCeoDashboard.tsx'
import { useLiveSession } from './context.ts'
import { liveHome } from './navigation.ts'

export function LiveWorkspacePage() {
  const { identity } = useLiveSession()
  if (!identity) return null
  if (identity.role === 'ceo') return <LiveCeoDashboard />
  return <Navigate to={liveHome(identity)} replace />
}
