import type { ReactNode } from 'react'
import { StageNote } from '@/components/StageNote.tsx'
import { useDocumentTitle } from '@/hooks/useDocumentTitle.ts'

type PageFrameProps = {
  title: string
  description: string
  children?: ReactNode
  width?: 'reading' | 'full'
  showStageNote?: boolean
  eyebrow?: ReactNode
}

export function PageFrame({ title, description, children, width = 'reading', showStageNote = true, eyebrow }: PageFrameProps) {
  useDocumentTitle(title)

  return (
    <article className={width === 'full' ? 'w-full max-w-[1440px]' : 'max-w-2xl'}>
      <header>
        {eyebrow && <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">{eyebrow}</div>}
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem] sm:leading-9">
          {title}
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-ink-soft">{description}</p>
      </header>
      {children ? <div className="mt-6">{children}</div> : null}
      {showStageNote && <StageNote>Route registered. The working screen is a later stage.</StageNote>}
    </article>
  )
}
