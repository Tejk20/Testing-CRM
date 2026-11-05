import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/operations')

export function OperationsPage() {
  return <PageFrame title={route.label} description={route.description} />
}
