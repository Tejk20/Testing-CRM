import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/automation')

export function AutomationPage() {
  return <PageFrame title={route.label} description={route.description} />
}
