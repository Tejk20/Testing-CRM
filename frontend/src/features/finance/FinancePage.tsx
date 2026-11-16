import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/finance')

export function FinancePage() {
  return <PageFrame title={route.label} description={route.description} />
}
