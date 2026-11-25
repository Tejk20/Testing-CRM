import { useEffect, useRef } from 'react'

/** Popup only: authorization codes are never persisted or sent to an arbitrary opener origin. */
export function AutomationOAuthCallback() {
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    const params = new URLSearchParams(window.location.search)
    window.history.replaceState(null, '', window.location.pathname)
    if (window.opener) {
      window.opener.postMessage({ type: 'snatcho-mail-oauth', state: params.get('state'),
        code: params.get('code') ?? undefined, error: params.get('error') ?? undefined }, window.location.origin)
      window.close()
    }
  }, [])
  return <main className="p-8"><h1>Mailbox authorization</h1><p>You can close this window and return to the CRM. If the connection did not complete, start again from Automation.</p></main>
}
