import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { useLocation } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { leaveToConnect } from '../auth/connectGmail'
import { errorMessage, hasStatus } from '../lib/apiErrors'
import type { Draft } from '../lib/emailDraft'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { ApplicationContact, DueFollowUp, Mailbox, OutgoingEmail } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /mailbox: whether this server can send, and the address you connected. */
export function useMailbox() {
  return useQuery({
    queryKey: queryKeys.mailbox.all,
    ...fromApiOrDemo(
      (signal) => api.get<Mailbox>('/mailbox', { signal }),
      () => demoApi.mailbox(),
    ),
  })
}

/** Go to Google to connect Gmail, and come back to this page. */
export function useConnectMailbox() {
  const queryClient = useQueryClient()
  const { pathname, search, hash } = useLocation()
  return useMutation({
    mutationFn: async () => {
      if (isDemo()) {
        queryClient.setQueryData(queryKeys.mailbox.all, demoApi.connectMailbox())
        return
      }
      const begun = await api.post<{ url: string; flow: string }>('/mailbox/connect/start')
      if (!leaveToConnect(begun, `${pathname}${search}${hash}`)) {
        throw new Error('storage')
      }
    },
  })
}

/** DELETE /mailbox: forget it, and give the permission back to Google. */
export function useDisconnectMailbox() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      if (isDemo()) demoApi.disconnectMailbox()
      else await api.delete('/mailbox')
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.mailbox.all }),
  })
}

export interface FollowUpRow extends DueFollowUp {
  /** The company's website is being searched for an address. */
  searching: boolean
}

/**
 * GET /follow-ups: the ones that are due. For each without an address, the company's website is
 * searched (POST /applications/{id}/contact/search) and its answer takes over.
 */
export function useFollowUps() {
  const query = useQuery({
    queryKey: queryKeys.followUps.all,
    ...fromApiOrDemo(
      (signal) => api.get<DueFollowUp[]>('/follow-ups', { signal }),
      () => demoApi.dueFollowUps(),
    ),
  })
  const due = query.data ?? []
  const searches = useQueries({
    queries: due.map(({ application, contact }) => ({
      queryKey: [...queryKeys.applications.contact(application.id), 'search'],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api.post<ApplicationContact>(`/applications/${application.id}/contact/search`, undefined, {
          signal,
        }),
      enabled: contact.can_search,
      retry: false,
    })),
  })
  const rows: FollowUpRow[] = due.map((row, index) => ({
    ...row,
    contact: searches[index]?.data ?? row.contact,
    searching: searches[index]?.isFetching ?? false,
  }))
  return { rows, isPending: query.isPending, error: query.error, refetch: query.refetch }
}

export type SendOutcome =
  | { state: 'sent' | 'maybe' | 'not_due' }
  /** `stop`: the next email would fail the same way. */
  | { state: 'failed'; message: string; stop: boolean }

/**
 * Send an email you confirmed. Every email gets its own key and the API sends a key once. So
 * after a lost connection the same key goes again, and the API answers what really happened.
 */
export function useSendEmail() {
  const queryClient = useQueryClient()
  const keys = useRef(new Map<number, string>())

  return async (
    applicationId: number,
    draft: Draft,
    { resumeId, followUp }: { resumeId: number | null; followUp: boolean },
  ): Promise<SendOutcome> => {
    const key = keys.current.get(applicationId) ?? crypto.randomUUID()
    keys.current.set(applicationId, key)
    const settled = () => {
      keys.current.delete(applicationId)
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      // Read again on the next visit: here, the ones just sent stay on the page.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.followUps.all,
        refetchType: 'none',
      })
    }
    if (isDemo()) {
      demoApi.followedUp(applicationId)
      settled()
      return { state: 'sent' }
    }
    try {
      const { state } = await api.post<{ state: string }>(
        `/applications/${applicationId}/send-email`,
        {
          request_key: key,
          ...draft,
          resume_id: resumeId,
          follow_up: followUp,
        } satisfies OutgoingEmail,
      )
      if (state === 'SENT') {
        settled()
        return { state: 'sent' }
      }
      if (state === 'FAILED') {
        keys.current.delete(applicationId)
        return { state: 'failed', message: 'It wasn’t sent. Try again.', stop: false }
      }
      settled()
      return { state: 'maybe' }
    } catch (error) {
      // An answer means nothing was sent, so the next try is a new email. No answer: same key.
      if (error instanceof ApiError) keys.current.delete(applicationId)
      if (error instanceof ApiError && error.detail === 'not_due') return { state: 'not_due' }
      if (error instanceof ApiError && error.detail === 'not_connected') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mailbox.all })
        return {
          state: 'failed',
          message: 'Google no longer lets JobBear send. Connect Gmail again.',
          stop: true,
        }
      }
      return {
        state: 'failed',
        message: errorMessage(error, 'It wasn’t sent. Try again.'),
        stop: !(error instanceof ApiError) || hasStatus(error, 429),
      }
    }
  }
}
