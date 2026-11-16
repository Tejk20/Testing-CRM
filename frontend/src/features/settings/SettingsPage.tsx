import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/settings')

export function SettingsPage() {
  return <PageFrame title={route.label} description={route.description} />
}
