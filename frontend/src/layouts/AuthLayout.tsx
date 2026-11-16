import { useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { Info } from 'lucide-react'
import { SkipLink } from '@/components/SkipLink.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary.tsx'
import { env } from '@/config/env.ts'
import { ThemeToggle } from '@/components/ThemeToggle.tsx'
import type { OrganizationDraft } from '@/features/onboarding/types.ts'

const steps = [
  { path: '/login', label: 'Account details', description: 'Preview sign-in and registration.' },
  { path: '/onboarding', label: 'Organization setup', description: 'Draft your first company workspace.' },
  { path: '/workspaces', label: 'Workspace selection', description: 'Explore the demo or review your draft.' },
]

export function AuthLayout({ live = false }: { live?: boolean }) {
  const { pathname } = useLocation()
  const [draft, setDraft] = useState<OrganizationDraft | null>(null)
  const activeStep = pathname === '/onboarding' ? 1 : pathname === '/workspaces' ? 2 : 0

  return (
    <div className="relative min-h-dvh bg-canvas text-ink">
      <SkipLink />
      <header className="border-b border-line bg-paper">
        <div className="mx-auto flex min-h-[var(--topbar-h)] max-w-6xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
          <Link to={live ? '/connect/login' : '/login'} className="flex min-w-0 items-center gap-3 rounded-sm" aria-label={`${env.appName} by Snatcho Labs`}>
            <span aria-hidden="true" className="h-7 w-1 shrink-0 rounded-sm bg-accent" />
            <span><span className="block text-sm font-semibold tracking-tight">{env.appName}</span><span className="block text-xs text-muted">Snatcho Labs</span></span>
          </Link>
          <div className="flex shrink-0 items-center gap-2 sm:gap-4"><ThemeToggle /><Link to="/dashboard" className="rounded-sm text-xs font-medium text-ink-soft underline underline-offset-4 sm:text-sm">Explore demo</Link></div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto grid max-w-6xl items-start gap-8 px-5 py-8 outline-none sm:px-8 sm:py-12 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-16">
        <aside className="hidden pt-2 lg:block" aria-label="Setup preview guide">
          <Badge tone="attention">{live ? 'Django connection' : 'Demo experience'}</Badge>
          <h2 className="mt-5 text-2xl font-semibold leading-8 tracking-tight">Start with the right workspace.</h2>
          <p className="mt-3 text-sm leading-6 text-muted">{live ? 'Sign in to an existing organization or register a new one.' : 'Preview how your organization and companies will fit into Analytical CRM.'}</p>
          {!live && <nav aria-label="Account and workspace setup" className="mt-8">
            <ol className="space-y-5">
              {steps.map((step, index) => (
                <li key={step.path}>
                  <Link to={step.path} aria-current={activeStep === index ? 'step' : undefined} className="flex items-start gap-3 rounded-sm">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium ${activeStep === index ? 'border-forest bg-forest text-on-brand' : 'border-line bg-paper text-muted'}`}>{index + 1}</span>
                    <span><span className={`block text-sm ${activeStep === index ? 'font-semibold text-ink' : 'font-medium text-ink-soft'}`}>{step.label}</span><span className="mt-1 block text-xs leading-5 text-muted">{step.description}</span></span>
                  </Link>
                </li>
              ))}
            </ol>
          </nav>}
        </aside>

        <div className="min-w-0 space-y-5">
          <div className="flex items-start gap-2.5 rounded-lg border border-gold/40 bg-gold/10 px-4 py-3 text-xs leading-5 text-ink-soft">
            <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
            <p>{live ? <><strong className="font-semibold text-ink">Live API mode.</strong> Requests use {env.apiBaseUrl || 'an unconfigured API origin'}. {env.apiBaseUrl ? 'Registration creates real backend records.' : 'Set VITE_API_BASE_URL to your Django origin and restart Vite.'}</> : <><strong className="font-semibold text-ink">UI preview only.</strong> Use sample details. No account, authenticated session or email is created.</>}</p>
          </div>
          <div className="rounded-lg border border-line bg-paper p-5 sm:p-8">
            <RouteErrorBoundary><Outlet context={{ draft, setDraft }} /></RouteErrorBoundary>
          </div>
          <p className="text-xs leading-5 text-muted">{live ? 'Tokens stay in memory and are cleared on reload or local sign-out. Backend permissions and licensing apply.' : 'The SunRaj demo remains available without sign-in. These screens do not grant workspace permissions.'}</p>
          <Link to={live ? '/login' : '/connect/login'} className="inline-block text-xs font-medium underline underline-offset-4">{live ? 'Use account UI preview instead' : 'Connect to Django instead'}</Link>
        </div>
      </main>
    </div>
  )
}
