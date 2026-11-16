import type { ReactNode } from 'react'

type BadgeProps = {
  children: ReactNode
  tone?: 'neutral' | 'positive' | 'attention' | 'negative'
}

const tones = {
  neutral: 'border-line bg-canvas text-ink-soft',
  positive: 'border-positive/20 bg-positive/5 text-positive',
  attention: 'border-gold/40 bg-gold/10 text-ink',
  negative: 'border-danger/25 bg-danger/5 text-danger',
}

export function Badge({ children, tone = 'neutral' }: BadgeProps) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {children}
    </span>
  )
}
