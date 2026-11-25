import { Link } from 'react-router'
import { useLiveSession } from '@/features/auth/live/context.ts'

export function MarketingPreparationLink() {
  const { identity } = useLiveSession()
  if (!identity || !['ceo', 'admin', 'sales'].includes(identity.role)) return null
  return <section aria-label="Marketing performance" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-paper p-4">
    <div><h2 className="text-sm font-semibold">Website & marketing performance</h2><p className="mt-1 text-xs text-muted">Prepare analytics connections, view demo reports and import SEO audits. Live analytics are not connected yet.</p></div>
    <Link to="/live/marketing-performance" className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm font-medium">Open marketing performance</Link>
  </section>
}
