export type Theme = 'light' | 'dark'
export const THEME_STORAGE_KEY = 'analytical-crm:theme'
const parseTheme = (value: unknown): Theme | null => value === 'light' || value === 'dark' ? value : null
type Snapshot = { theme: Theme; preference: Theme | null; saveFailed: boolean }
type Media = {
  matches: boolean
  addEventListener?: (type: 'change', listener: () => void) => void
  removeEventListener?: (type: 'change', listener: () => void) => void
  addListener?: (listener: () => void) => void
  removeListener?: (listener: () => void) => void
}
type Environment = {
  root?: Pick<HTMLElement, 'setAttribute'>
  storage?: Pick<Storage, 'getItem' | 'setItem'>
  media?: Media
  events?: {
    addEventListener(type: 'storage', listener: (event: StorageEvent) => void): void
    removeEventListener(type: 'storage', listener: (event: StorageEvent) => void): void
  }
}

function browserEnvironment(): Environment {
  if (typeof window === 'undefined') return {}
  let storage: Environment['storage'], media: Media | undefined
  try { storage = window.localStorage } catch { /* Browsing restrictions must not prevent rendering. */ }
  try { media = window.matchMedia?.('(prefers-color-scheme: dark)') } catch { /* Older/limited browsers use light. */ }
  return { root: document.documentElement, storage, media, events: window }
}

/** Presentation preference only: never reads or writes session/organization/business records. */
export function createThemeStore({ root, storage, media, events }: Environment = browserEnvironment()) {
  function readPreference() { try { return parseTheme(storage?.getItem(THEME_STORAGE_KEY)) } catch { return null } }
  const resolve = (preference: Theme | null): Theme => preference ?? (media?.matches ? 'dark' : 'light')
  const listeners = new Set<() => void>()
  const preference = readPreference()
  let snapshot: Snapshot = { theme: resolve(preference), preference, saveFailed: false }
  root?.setAttribute('data-theme', snapshot.theme)
  function update(preference: Theme | null, saveFailed = false) {
    const theme = resolve(preference)
    root?.setAttribute('data-theme', theme)
    if (snapshot.theme === theme && snapshot.preference === preference && snapshot.saveFailed === saveFailed) return
    snapshot = { theme, preference, saveFailed }
    listeners.forEach((listener) => listener())
  }
  function systemChanged() { if (snapshot.preference === null) update(null) }
  function storageChanged(event: StorageEvent) {
    if ((event.key !== THEME_STORAGE_KEY && event.key !== null) || (event.storageArea && event.storageArea !== storage)) return
    update(event.key === null ? readPreference() : parseTheme(event.newValue))
  }
  function connect() {
    if (!snapshot.saveFailed) update(readPreference())
    else systemChanged()
    if (media?.addEventListener) media.addEventListener('change', systemChanged)
    else media?.addListener?.(systemChanged)
    events?.addEventListener('storage', storageChanged)
  }
  function disconnect() {
    if (media?.removeEventListener) media.removeEventListener('change', systemChanged)
    else media?.removeListener?.(systemChanged)
    events?.removeEventListener('storage', storageChanged)
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) connect()
      return () => { listeners.delete(listener); if (!listeners.size) disconnect() }
    },
    toggle() {
      const theme: Theme = snapshot.theme === 'light' ? 'dark' : 'light'
      let saveFailed = false
      try { if (!storage) throw new Error('Storage unavailable'); storage.setItem(THEME_STORAGE_KEY, theme) } catch { saveFailed = true }
      // An explicit choice still applies for this tab when persistence is unavailable.
      update(theme, saveFailed)
    },
  }
}

let store: ReturnType<typeof createThemeStore> | undefined
export function getThemeStore() { return store ??= createThemeStore() }
