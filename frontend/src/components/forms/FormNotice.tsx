import { useEffect, useRef, type ReactNode } from 'react'
import { CircleAlert, Info } from 'lucide-react'

export function FormNotice({ children, kind = 'info', focusOnMount = false }: { children: ReactNode; kind?: 'info' | 'error'; focusOnMount?: boolean }) {
  const Icon = kind === 'error' ? CircleAlert : Info
  const notice = useRef<HTMLDivElement>(null)
  useEffect(() => { if (focusOnMount) notice.current?.focus() }, [focusOnMount])
  return (
    <div ref={notice} tabIndex={focusOnMount ? -1 : undefined} role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm leading-6 outline-none ${kind === 'error' ? 'border-danger/25 bg-danger/5 text-danger' : 'border-line bg-canvas text-ink-soft'}`}>
      <Icon size={17} aria-hidden="true" className="mt-1 shrink-0" />
      <div>{children}</div>
    </div>
  )
}
