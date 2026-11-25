import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { useLocation } from 'react-router'
import { AutomationWorkspace } from './AutomationWorkspace.tsx'

const route = moduleRoute('/automation')

export function AutomationPage() {
  const location = useLocation()
  if (location.pathname.startsWith('/live/')) return <AutomationWorkspace />
  return <PageFrame title={route.label} description={route.description} showStageNote={false}>
    <p>Inbox and role-based work require a signed-in CRM workspace. <a href="/connect/login" className="underline">Connect to your CRM</a>.</p>
  </PageFrame>
}
