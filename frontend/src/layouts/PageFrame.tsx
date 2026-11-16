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
  workspace?: boolean
  action?: ReactNode
}

export function PageFrame({ title, description, children, width = 'reading', showStageNote = true, eyebrow, workspace = false, action }: PageFrameProps) {
  useDocumentTitle(title)
  const heading = <>
    {eyebrow && <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">{eyebrow}</div>}
    <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem] sm:leading-9">{title}</h1>
    <p className="mt-2 max-w-xl text-sm leading-6 text-ink-soft">{description}</p>
  </>

  return (
    <article className={(workspace ? 'workspace-page ' : '') + (width === 'full' ? 'w-full max-w-[1440px]' : 'max-w-2xl')}>
      <header className={action ? 'flex flex-wrap items-start justify-between gap-4' : undefined}>
        {action ? <div>{heading}</div> : heading}
        {action}
      </header>
      {children ? <div className="mt-6">{children}</div> : null}
      {showStageNote && <StageNote>Route registered. The working screen is a later stage.</StageNote>}
    </article>
  )
}
