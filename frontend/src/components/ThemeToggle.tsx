import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { getThemeStore } from '@/lib/theme/store.ts'

/** Shared by the application topbar and account header, independent of role/session. */
export function ThemeToggle() {
  const store = getThemeStore()
  const { theme, saveFailed } = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const dark = theme === 'dark'
  const Icon = dark ? Sun : Moon
  return <div className="relative shrink-0">
    <button type="button" onClick={store.toggle} aria-label="Dark mode" aria-pressed={dark} title={'Switch to ' + (dark ? 'light' : 'dark') + ' mode'} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2.5 text-sm font-medium text-ink-soft hover:bg-canvas hover:text-ink">
      <Icon size={17} aria-hidden="true" /><span className="hidden lg:inline">{dark ? 'Dark' : 'Light'}</span>
    </button>
    {saveFailed && <p role="status" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-md border border-line bg-paper p-3 text-xs leading-5 text-ink shadow-sm">Theme changed for this tab. Browser storage is unavailable, so this choice could not be saved.</p>}
  </div>
}
