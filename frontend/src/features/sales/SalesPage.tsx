import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/sales')

export function SalesPage() {
  return <PageFrame title={route.label} description={route.description} />
}
