import { demoWorkspace } from '../../../config/workspace.ts'
import { throwIfAborted } from '../../../lib/browser/abort.ts'
import type { OrganizationPreviewService } from '../types.ts'

/** Stateless local previews. Returned drafts have no server IDs and are never persisted. */
export const demoOrganizationService: OrganizationPreviewService = {
  async previewOrganization(input, { signal } = {}) {
    throwIfAborted(signal)
    await Promise.resolve()
    throwIfAborted(signal)
    return {
      kind: 'organization-draft',
      persisted: false,
      draft: {
        organizationName: input.organizationName.trim(),
        company: { name: input.companyName.trim(), currency: input.currency, timeZone: input.timeZone },
      },
    }
  },
  async listWorkspaces({ signal } = {}) {
    throwIfAborted(signal)
    await Promise.resolve()
    throwIfAborted(signal)
    return [{ kind: 'demo', scope: { ...demoWorkspace.scope }, name: demoWorkspace.companyName, description: 'CEO dashboard with illustrative travel-business figures.' }]
  },
}
