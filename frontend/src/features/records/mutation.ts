import { ApiError } from '../../lib/api/errors.ts'
import { throwIfAborted } from '../../lib/browser/abort.ts'
import type { ServiceRequestOptions } from '../../lib/api/client.ts'
import { recordMutationValues } from './fields.ts'
import type { BusinessRecord, ResourceKind, createRecordsService } from './service.ts'

export class RecordWriteUncertainError extends Error {
  constructor() { super('Creation may already have succeeded. Cancel and check the organization’s records before creating another. Repeated creation from this form is blocked.') }
}
export function uncertainCreate(cause: unknown): boolean {
  if (cause instanceof ApiError) return ['network', 'timeout', 'invalid-response'].includes(cause.kind)
    || (cause.kind === 'http' && (cause.status === 408 || (cause.status !== null && cause.status >= 500)))
  // An abort after dispatch also cannot prove the server did not create the record.
  return true
}

/** Per-editor guard only. Cross-tab/device idempotency requires a backend creation contract. */
export function createRecordMutation(kind: ResourceKind, service: ReturnType<typeof createRecordsService>, original?: BusinessRecord) {
  let uncertain = false, running = false
  return {
    isUncertain: () => uncertain,
    async submit(values: Record<string, string>, options: ServiceRequestOptions = {}) {
      if (uncertain) throw new RecordWriteUncertainError()
      if (running) throw new ApiError('invalid-request', 'A record save is already in progress.')
      throwIfAborted(options.signal)
      running = true
      try {
        return original ? await service.update(original.id, recordMutationValues(kind, values, original), options) : await service.create(values, options)
      } catch (cause) {
        if (!original && uncertainCreate(cause)) { uncertain = true; throw new RecordWriteUncertainError() }
        throw cause
      } finally { running = false }
    },
  }
}
