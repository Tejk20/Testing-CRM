import type { WorkspaceScope } from '../../config/workspace.ts'
import type { ServiceRequestOptions } from '../../lib/api/client.ts'

/** Proposed frontend operations; HTTP paths, multipart fields and job semantics remain unconfirmed. */
export type WorkbookUpload = WorkspaceScope & {
  file: File
  reportType: string
  reportingPeriod?: string
}

/** Inspection concepts already present in engine/ingestion.py, normalized for future UI use. */
export type SheetInspection = {
  name: string
  rows: number
  columns: number
  nonEmptyCells: number
  likelyHeaderRow: number | null
  headerConfidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE'
  detectedHeaders: string[]
  warnings: string[]
}

export type WorkbookInspection = WorkspaceScope & {
  filename: string
  reportType: string
  fileHash: string
  fileSizeBytes: number
  /** Suggested/supplied period only; this does not certify an accounting period. */
  reportingPeriod: string | null
  sheets: SheetInspection[]
}

export interface WorkbookIngestionService {
  /** Adapter may coordinate asynchronous processing later, once the backend lifecycle is agreed. */
  inspect(upload: WorkbookUpload, options?: ServiceRequestOptions): Promise<WorkbookInspection>
}
