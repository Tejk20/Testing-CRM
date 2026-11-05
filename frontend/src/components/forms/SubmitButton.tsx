import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

type SubmitButtonProps = { children: ReactNode; pending: boolean; pendingLabel?: string; disabled?: boolean }

export function SubmitButton({ children, pending, pendingLabel = 'Previewing…', disabled }: SubmitButtonProps) {
  return (
    <button type="submit" disabled={pending || disabled} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-paper hover:bg-forest/90 disabled:cursor-wait disabled:opacity-65">
      {pending && <LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" />}
      {pending ? pendingLabel : children}
    </button>
  )
}
