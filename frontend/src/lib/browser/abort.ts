/** Older AbortSignals may not have throwIfAborted/any. Cancellation must still fail closed. */
export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The operation was cancelled.', 'AbortError')
}

export function combineAbortSignals(signals: readonly AbortSignal[]): { signal: AbortSignal; dispose: () => void } {
  if (signals.length === 1) return { signal: signals[0]!, dispose: () => {} }
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') return { signal: AbortSignal.any([...signals]), dispose: () => {} }
  const controller = new AbortController()
  const listeners: { signal: AbortSignal; handler: () => void }[] = []
  const dispose = () => { for (const { signal, handler } of listeners) signal.removeEventListener('abort', handler); listeners.length = 0 }
  for (const signal of signals) {
    if (signal.aborted) { controller.abort(signal.reason); dispose(); break }
    const handler = () => { controller.abort(signal.reason); dispose() }
    listeners.push({ signal, handler })
    signal.addEventListener('abort', handler, { once: true })
  }
  return { signal: controller.signal, dispose }
}
