import type { ReactNode } from 'react'
import { CircleDashed } from 'lucide-react'

type StageNoteProps = {
  children: ReactNode
}

export function StageNote({ children }: StageNoteProps) {
  return (
    <p className="mt-8 flex items-start gap-2 border-t border-line pt-4 text-sm leading-6 text-muted">
      <CircleDashed aria-hidden="true" className="mt-1 shrink-0" size={15} strokeWidth={1.75} />
      <span>{children}</span>
    </p>
  )
}
