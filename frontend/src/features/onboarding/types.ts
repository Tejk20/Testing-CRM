import type { Dispatch, SetStateAction } from 'react'
import type { WorkspaceScope } from '../../config/workspace.ts'
import type { ServiceRequestOptions } from '../../lib/api/client.ts'

export type OrganizationValues = {
  organizationName: string
  companyName: string
  currency: string
  timeZone: string
}

export type OrganizationDraft = {
  organizationName: string
  company: { name: string; currency: string; timeZone: string }
}

export type OrganizationPreviewReceipt = { kind: 'organization-draft'; persisted: false; draft: OrganizationDraft }
export type WorkspacePreview = { kind: 'demo'; scope: WorkspaceScope; name: string; description: string }

/** Proposed UI operations, not a membership or organization API contract. */
export interface OrganizationPreviewService {
  previewOrganization(input: OrganizationValues, options?: ServiceRequestOptions): Promise<OrganizationPreviewReceipt>
  listWorkspaces(options?: ServiceRequestOptions): Promise<WorkspacePreview[]>
}

export type DemoOnboardingContext = {
  draft: OrganizationDraft | null
  setDraft: Dispatch<SetStateAction<OrganizationDraft | null>>
}
