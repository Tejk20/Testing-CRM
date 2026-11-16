import { Component, Fragment, createRef, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode; resetKey?: string; recoveryHref?: '/connect/login' | '/dashboard' }
type State = { failed: boolean; attempt: number; resetKey?: string }

/** Render recovery only. Expected API/storage failures keep their existing explicit error states. */
export class ScreenErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, attempt: 0, resetKey: this.props.resetKey }
  private notice = createRef<HTMLDivElement>()

  static getDerivedStateFromError() { return { failed: true } }
  static getDerivedStateFromProps(props: Props, state: State) {
    if (props.resetKey === state.resetKey) return null
    return { resetKey: props.resetKey, ...(state.failed ? { failed: false, attempt: state.attempt + 1 } : {}) }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env?.DEV) console.error('[Analytical CRM] Screen rendering failed', error, info.componentStack)
    this.notice.current?.focus()
  }
  render() {
    if (!this.state.failed) return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>
    const href = this.props.recoveryHref ?? '/connect/login'
    return <div ref={this.notice} tabIndex={-1} role="alert" className="mx-auto my-8 max-w-xl space-y-5 rounded-lg border border-line bg-paper p-6 text-ink sm:p-8">
      <div><p className="text-xs font-medium text-muted">Analytical CRM</p><h1 className="mt-2 text-xl font-semibold">This screen couldn’t be displayed</h1></div>
      <p className="text-sm leading-6 text-muted">An unexpected display error occurred. Your saved records have not been cleared. If this happened after saving, check the record before submitting again.</p>
      <div className="flex flex-wrap items-center gap-4"><button type="button" onClick={() => this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }))} className="min-h-11 rounded-md bg-forest px-4 py-2 text-sm font-medium text-on-brand">Try this screen again</button><a href={href} className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium underline underline-offset-4">{href === '/connect/login' ? 'Return to live sign-in' : 'Return to demo dashboard'}</a></div>
      <p className="text-xs leading-5 text-muted">If the error continues, reload the page or use a current browser. Refreshing may require signing in again; it does not delete organization records.</p>
    </div>
  }
}
