import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { ScreenErrorBoundary } from './ScreenErrorBoundary.tsx'

export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  const live = pathname === '/live' || pathname.startsWith('/live/') || pathname.startsWith('/connect')
  return <ScreenErrorBoundary resetKey={pathname + search} recoveryHref={live ? '/connect/login' : '/dashboard'}>{children}</ScreenErrorBoundary>
}
