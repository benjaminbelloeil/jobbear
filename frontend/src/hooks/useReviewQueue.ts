import { useQuery } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { demoApi } from '../sample/demoApi'
import type { Email } from '../types'
import { fromApiOrDemo } from './demoQuery'

/**
 * GET /emails/review: emails waiting for a decision, newest first.
 * The Inbox page, the sidebar badge and the dashboard button all call this; they share one
 * cache entry (same key), so it's one request, not three.
 */
export function useReviewQueue() {
  return useQuery({
    queryKey: queryKeys.emails.review(),
    ...fromApiOrDemo(
      (signal) => api.get<Email[]>('/emails/review', { signal }),
      () => demoApi.reviewQueue(),
    ),
  })
}
