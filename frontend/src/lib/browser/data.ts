/** Workflow snapshots contain only validated JSON values, exactly like their storage representation. */
export function copyJsonValue<Value>(value: Value): Value {
  return typeof globalThis.structuredClone === 'function' ? globalThis.structuredClone(value) : JSON.parse(JSON.stringify(value)) as Value
}

function browserLocks(): Pick<LockManager, 'request'> | null {
  try { return globalThis.navigator?.locks ?? null } catch { return null }
}
export function runBrowserExclusive<Value>(key: string, operation: () => Value, locks: Pick<LockManager, 'request'> | null = browserLocks()): Promise<Value> {
  return Promise.resolve().then(() => typeof locks?.request === 'function' ? locks.request(key, operation) : operation())
}
