import { CircleAlert, Inbox, LoaderCircle } from 'lucide-react'

type DataStateProps = {
  kind: 'loading' | 'error' | 'empty'
  title: string
  description: string
  onRetry?: () => void
}

export function DataState({ kind, title, description, onRetry }: DataStateProps) {
  const Icon = kind === 'loading' ? LoaderCircle : kind === 'error' ? CircleAlert : Inbox

  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className="rounded-lg border border-line bg-paper px-6 py-12 text-center">
      <Icon aria-hidden="true" size={24} className={`mx-auto text-muted ${kind === 'loading' ? 'motion-safe:animate-spin' : ''}`} />
      <h2 className="mt-4 text-sm font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">{description}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="mt-5 rounded-md border border-line bg-paper px-4 py-2 text-sm font-medium hover:bg-canvas">
          Try again
        </button>
      )}
    </div>
  )
}
