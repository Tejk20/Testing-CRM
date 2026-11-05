import type { ReactNode } from 'react'
import { StageNote } from '@/components/StageNote.tsx'
import { useDocumentTitle } from '@/hooks/useDocumentTitle.ts'

type PageFrameProps = {
  title: string
  description: string
  children?: ReactNode
}

export function PageFrame({ title, description, children }: PageFrameProps) {
  useDocumentTitle(title)

  return (
    <article className="max-w-2xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-[1.75rem] sm:leading-9">
          {title}
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-ink-soft">{description}</p>
      </header>
      {children ? <div className="mt-6">{children}</div> : null}
      <StageNote>Route registered. The working screen is a later stage.</StageNote>
    </article>
  )
}
