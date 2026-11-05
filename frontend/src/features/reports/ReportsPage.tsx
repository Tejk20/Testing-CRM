import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/reports')

export function ReportsPage() {
  return <PageFrame title={route.label} description={route.description} />
}
