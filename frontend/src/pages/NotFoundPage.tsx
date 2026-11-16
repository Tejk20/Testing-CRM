import { Link } from 'react-router'
import { useDocumentTitle } from '@/hooks/useDocumentTitle.ts'

export function NotFoundPage() {
  useDocumentTitle('Page not found')

  return (
    <article className="max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">Page not found</h1>
      <p className="mt-2 text-sm leading-6 text-ink-soft">This address is not a registered module.</p>
      <p className="mt-6">
        <Link
          to="/dashboard"
          className="text-sm font-medium text-ink underline decoration-line underline-offset-4"
        >
          Back to Dashboard
        </Link>
      </p>
    </article>
  )
}
