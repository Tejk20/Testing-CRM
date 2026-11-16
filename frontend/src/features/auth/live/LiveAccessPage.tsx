import { Navigate } from 'react-router'
import { useLiveSession } from './context.ts'
import { liveHome } from './navigation.ts'
import { DataState } from '@/components/ui/DataState.tsx'

/** A useful denied-access destination, not a dashboard for users without workspace capabilities. */
export function LiveAccessPage() {
  const { identity } = useLiveSession()
  if (!identity) return null
  const home = liveHome(identity)
  if (home !== '/live/access') return <Navigate to={home} replace />
  return <div className="mx-auto max-w-xl py-12"><DataState kind="empty" title="No workspace access assigned" description={'You are signed in to ' + identity.organization.name + '. Ask your organization administrator to assign the required workspace permissions, then use Refresh access above.'} /></div>
}
