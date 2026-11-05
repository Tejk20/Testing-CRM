import { moduleRoute } from '@/config/routes.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'

const route = moduleRoute('/crm')

export function CrmPage() {
  return <PageFrame title={route.label} description={route.description} />
}
