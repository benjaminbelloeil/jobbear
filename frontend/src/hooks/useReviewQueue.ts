import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { demoApi } from '../sample/demoApi'
import type { Email, EmailBody } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** While an email that just arrived is being sorted, look again this often. */
const SORTING_POLL_MS = 5_000
/** Past this it isn't "just arrived" (the daily AI limit, or the AI is down): stop asking. */
const SORTING_WINDOW_MS = 10 * 60_000

export const isUnsorted = (email: Email) => email.processed_at === null

const beingSorted = (email: Email) =>
  isUnsorted(email) && Date.now() - Date.parse(email.received_at) < SORTING_WINDOW_MS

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
    refetchInterval: (query) => (query.state.data?.some(beingSorted) ? SORTING_POLL_MS : false),
  })
}

/** GET /emails/{id}/body: the whole email, read only once it's opened. It never changes. */
export function useEmailBody(id: number, open: boolean) {
  return useQuery({
    queryKey: queryKeys.emails.body(id),
    ...fromApiOrDemo(
      (signal) => api.get<EmailBody>(`/emails/${id}/body`, { signal }),
      () => demoApi.emailBody(id),
    ),
    enabled: open,
    staleTime: Infinity,
  })
}

/**
 * When an email gets sorted, it may have added or moved an application: read those again, so
 * they show up without a reload.
 */
export function useRefreshWhenSorted(emails: Email[] | undefined) {
  const queryClient = useQueryClient()
  const unsorted = emails?.filter(isUnsorted).length ?? 0
  const before = useRef(unsorted)
  useEffect(() => {
    if (unsorted < before.current) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    }
    before.current = unsorted
  }, [unsorted, queryClient])
}
