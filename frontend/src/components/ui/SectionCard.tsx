import { ChevronDown } from 'lucide-react'
import { useId, type ReactNode } from 'react'

type SectionCardProps = {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  appearance?: 'card' | 'section'
  disclosure?: { initiallyOpen?: boolean; contentId?: string }
}

export function SectionCard({ title, description, action, children, appearance = 'card', disclosure }: SectionCardProps) {
  const titleId = useId()
  const plain = appearance === 'section'

  if (disclosure) {
    return (
      <details open={disclosure.initiallyOpen} className="group/disclosure w-full min-w-0 self-start rounded-lg border border-line bg-paper">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
          <h2 className="min-w-0 break-words text-sm font-semibold text-ink">{title}</h2>
          <ChevronDown aria-hidden="true" size={18} className="shrink-0 text-muted group-open/disclosure:rotate-180" />
        </summary>
        <div id={disclosure.contentId} className="space-y-4 border-t border-line p-5">
          {(description || action) && <div className="flex flex-wrap items-start justify-between gap-3">
            {description && <p className="text-xs leading-5 text-muted">{description}</p>}
            {action}
          </div>}
          {children}
        </div>
      </details>
    )
  }

  return (
    <section aria-labelledby={titleId} className={plain ? 'workspace-section min-w-0 border-b border-line pb-6' : 'min-w-0 rounded-lg border border-line bg-paper'}>
      <div className={plain ? 'flex flex-wrap items-start justify-between gap-3' : 'flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4'}>
        <div>
          <h2 id={titleId} className={plain ? 'text-base font-semibold text-ink' : 'text-sm font-semibold text-ink'}>{title}</h2>
          {description && <p className="mt-1 text-xs leading-5 text-muted">{description}</p>}
        </div>
        {action}
      </div>
      <div className={plain ? 'pt-4' : 'p-5'}>{children}</div>
    </section>
  )
}
