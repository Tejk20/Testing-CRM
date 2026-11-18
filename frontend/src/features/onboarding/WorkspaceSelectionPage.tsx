import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Building2 } from 'lucide-react'
import { DataState } from '@/components/ui/DataState.tsx'
import { Badge } from '@/components/ui/Badge.tsx'
import { demoWorkspace } from '@/config/workspace.ts'
import { PageFrame } from '@/layouts/PageFrame.tsx'
import { previewErrorMessage } from '@/lib/forms/validation.ts'
import { throwIfAborted } from '@/lib/browser/abort.ts'
import { demoOrganizationService } from './services/demoOrganizationService.ts'
import type { OrganizationPreviewService, WorkspacePreview } from './types.ts'
import { useOnboardingDraft } from './useOnboardingDraft.ts'

type CatalogSnapshot = { service: OrganizationPreviewService; attempt: number; workspaces: WorkspacePreview[]; error: string | null }

export function WorkspaceSelectionPage({ service = demoOrganizationService }: { service?: OrganizationPreviewService }) {
  const { draft } = useOnboardingDraft()
  const [snapshot, setSnapshot] = useState<CatalogSnapshot | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    Promise.resolve().then(() => { throwIfAborted(controller.signal); return service.listWorkspaces({ signal: controller.signal }) })
      .then((workspaces) => { if (!controller.signal.aborted) setSnapshot({ service, attempt, workspaces, error: null }) })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setSnapshot({ service, attempt, workspaces: [], error: previewErrorMessage(cause) }) })
    return () => controller.abort()
  }, [service, attempt])

  const current = snapshot?.service === service && snapshot.attempt === attempt
  const selectedWorkspace = current ? snapshot.workspaces.find((workspace) => workspace.scope.workspaceId === selected) : undefined
  const canOpenDemo = selectedWorkspace?.scope.workspaceId === demoWorkspace.scope.workspaceId && selectedWorkspace.scope.companyId === demoWorkspace.scope.companyId

  return (
    <PageFrame title="Choose a workspace" description="Explore SunRaj's sample dashboard or review an organization draft." showStageNote={false}>
      {!current ? <DataState kind="loading" title="Loading workspace previews" description="Preparing the available demo workspace." /> : snapshot.error ? (
        <DataState kind="error" title="Workspace previews unavailable" description={snapshot.error} onRetry={() => setAttempt((value) => value + 1)} />
      ) : (
        <div className="space-y-5">
          {snapshot.workspaces.length === 0 && !draft ? <DataState kind="empty" title="No workspace previews" description="You can still prepare an organization draft below." /> : (
            <fieldset className="space-y-3">
              <legend className="mb-3 text-sm font-medium text-ink-soft">Select a workspace preview</legend>
              {snapshot.workspaces.map((workspace) => (
                <label key={workspace.scope.workspaceId} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${selected === workspace.scope.workspaceId ? 'border-forest bg-canvas' : 'border-line hover:bg-canvas/60'}`}>
                  <input type="radio" name="workspace" value={workspace.scope.workspaceId} checked={selected === workspace.scope.workspaceId} onChange={() => setSelected(workspace.scope.workspaceId)} className="mt-1 h-4 w-4 shrink-0 accent-forest" />
                  <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center justify-between gap-2"><span className="break-words text-sm font-semibold">{workspace.name}</span><Badge tone="attention">Demo data</Badge></span><span className="mt-2 block text-xs leading-5 text-muted">{workspace.description}</span></span>
                </label>
              ))}
              {draft && (
                <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 ${selected === 'organization-draft' ? 'border-forest bg-canvas' : 'border-line hover:bg-canvas/60'}`}>
                  <input type="radio" name="workspace" value="organization-draft" checked={selected === 'organization-draft'} onChange={() => setSelected('organization-draft')} className="mt-1 h-4 w-4 shrink-0 accent-forest" />
                  <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center justify-between gap-2"><span className="break-words text-sm font-semibold">{draft.company.name}</span><Badge>Draft only</Badge></span><span className="mt-2 block break-words text-xs leading-5 text-muted">{draft.organizationName} · No workspace or business data has been created.</span></span>
                </label>
              )}
            </fieldset>
          )}
          {canOpenDemo ? (
            <Link to="/dashboard" className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand hover:bg-forest/90">Open SunRaj demo dashboard</Link>
          ) : selected === 'organization-draft' && draft ? (
            <Link to="/onboarding" className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-forest px-4 py-2.5 text-sm font-medium text-on-brand hover:bg-forest/90">Review organization draft</Link>
          ) : <p role="status" className="text-sm leading-6 text-muted">{selectedWorkspace ? 'This workspace is not connected to a demo dashboard.' : 'Select a preview to continue. No sign-in or workspace permission is implied.'}</p>}
          <p className="text-xs leading-5 text-muted">Drafts exist only while this preview flow is open. Refreshing or opening the demo dashboard clears them.</p>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-5 text-sm"><Building2 size={16} aria-hidden="true" className="text-muted" /><Link to="/onboarding" className="rounded-sm font-medium text-ink-soft underline underline-offset-4">{draft ? 'Edit organization draft' : 'Preview a new organization'}</Link></div>
    </PageFrame>
  )
}
