import { Link } from 'react-router'
import { FormNotice } from '@/components/forms/FormNotice.tsx'
import type { AuthPreviewReceipt } from './types.ts'

type AuthReceiptProps = {
  receipt: AuthPreviewReceipt
  next?: { to: string; label: string }
  onReset: () => void
}

export function AuthReceipt({ receipt, next, onReset }: AuthReceiptProps) {
  return (
    <div className="space-y-5">
      <FormNotice focusOnMount>{receipt.message}</FormNotice>
      {next && <Link to={next.to} className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand hover:bg-forest/90">{next.label}</Link>}
      <button type="button" onClick={onReset} className="rounded-sm text-sm font-medium text-ink-soft underline underline-offset-4">Return to the form</button>
    </div>
  )
}
