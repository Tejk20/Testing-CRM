import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/analytics')

export function AnalyticsPage() {
  return <PageFrame title={route.label} description={route.description} />
}
