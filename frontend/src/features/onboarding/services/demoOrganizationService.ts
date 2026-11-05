import { demoWorkspace } from '../../../config/workspace.ts'
import type { OrganizationPreviewService } from '../types.ts'

/** Stateless local previews. Returned drafts have no server IDs and are never persisted. */
export const demoOrganizationService: OrganizationPreviewService = {
  async previewOrganization(input, { signal } = {}) {
    signal?.throwIfAborted()
    await Promise.resolve()
    signal?.throwIfAborted()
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
    signal?.throwIfAborted()
    await Promise.resolve()
    signal?.throwIfAborted()
    return [{ kind: 'demo', scope: { ...demoWorkspace.scope }, name: demoWorkspace.companyName, description: 'CEO dashboard with illustrative travel-business figures.' }]
  },
}
