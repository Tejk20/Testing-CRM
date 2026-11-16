import { useId, type ReactNode } from 'react'

type SectionCardProps = {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  appearance?: 'card' | 'section'
}

export function SectionCard({ title, description, action, children, appearance = 'card' }: SectionCardProps) {
  const titleId = useId()
  const plain = appearance === 'section'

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
