import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { StatusCheck, SystemStatus } from '../types'
import { fromApiOrDemo } from './demoQuery'

/**
 * GET /system/status: one row per moving part (database, AI key, email, last sync...).
 * Cheap on the server (no AI call), so it refetches when the tab regains focus.
 */
export function useSystemStatus() {
  return useQuery({
    queryKey: queryKeys.system.status(),
    ...fromApiOrDemo(
      (signal) => api.get<SystemStatus>('/system/status', { signal }),
      () => demoApi.systemStatus(),
    ),
  })
}

/**
 * POST /system/ai-test: one real AI call on a made-up email. A button, not a query: it
 * spends a request from the provider's quota, so it only runs when asked. Its result is
 * shown until the next "Check again", which resets it (see StatusSettings).
 */
export function useAiTest() {
  return useMutation({
    mutationFn: isDemo()
      ? () => Promise.resolve().then(() => demoApi.aiTest())
      : () => api.post<StatusCheck>('/system/ai-test'),
  })
}
