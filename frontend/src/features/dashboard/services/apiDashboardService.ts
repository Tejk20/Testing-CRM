import type { ApiClient, ApiRequest } from '../../../lib/api/client.ts'
import type { CeoDashboardQuery, CeoDashboardService } from '../types.ts'
import { decodeDashboardResponse } from './dashboardResponse.ts'

type DashboardApiBinding = {
  client: ApiClient
  /** Supply the actual path, method and parameter names only after backend agreement. */
  buildRequest: (query: CeoDashboardQuery) => ApiRequest
  /** Unwrap/map the confirmed wire response into the existing frontend model. */
  mapResponse: (payload: unknown, query: CeoDashboardQuery) => unknown
}

/** No default endpoint and no automatic switch from mock mode. */
export function createApiDashboardService(binding: DashboardApiBinding): CeoDashboardService {
  return {
    async load(query, options) {
      return binding.client.request(
        binding.buildRequest(query),
        (payload) => decodeDashboardResponse(binding.mapResponse(payload, query), query),
        options,
      )
    },
  }
}
