import { Link, NavLink } from 'react-router'

export type WorkspaceNavItem = { label: string; to: string; active?: boolean; end?: boolean } | { label: string; active: boolean; onSelect: () => void }
export function WorkspaceNav({ label, items }: { label: string; items: WorkspaceNavItem[] }) {
  const style = (active: boolean) => 'inline-flex min-h-11 shrink-0 items-center border-b-2 px-1 pb-3 pt-2 text-sm font-medium ' + (active ? 'border-forest text-ink' : 'border-transparent text-muted hover:border-line hover:text-ink')
  return <nav aria-label={label} className="flex gap-6 overflow-x-auto border-b border-line">
    {items.map((item) => !('to' in item) ? <button key={item.label} type="button" aria-pressed={item.active} onClick={item.onSelect} className={style(item.active)}>{item.label}</button> : item.active === undefined ? <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => style(isActive)}>{item.label}</NavLink> : <Link key={item.to} to={item.to} aria-current={item.active ? 'page' : undefined} className={style(item.active)}>{item.label}</Link>)}
  </nav>
}
