import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { leaveToConnect } from '../auth/connectGmail'
import { errorMessage, hasStatus } from '../lib/apiErrors'
import type { Draft } from '../lib/emailDraft'
import { getAttempt, setAttempt } from '../lib/sendAttempts'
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
    // Only while there is none: an address saved since then beats an older search.
    contact: (row.contact.can_search && searches[index]?.data) || row.contact,
    searching: searches[index]?.isFetching ?? false,
  }))
  return { rows, isPending: query.isPending, error: query.error, refetch: query.refetch }
}

export type SendOutcome =
  /** `earlier`: a version from before an edit went out, and this one didn't. */
  | { state: 'sent' | 'earlier' | 'maybe' | 'not_due' }
  /**
   * `failed` surely didn't go out. `unclear`: no answer came, and trying again finds out.
   * `stop`: the next email would fail the same way.
   */
  | { state: 'failed' | 'unclear'; message: string; stop: boolean }

/** The API said no before anything went out. A server that broke halfway proves nothing. */
const surelyNotSent = (error: unknown) =>
  error instanceof ApiError &&
  (error.detail === 'not_sent' || (error.status < 500 && error.status !== 408))

/**
 * Send an email you confirmed. Every email gets its own key and the API sends a key once. So
 * without an answer the same key goes again, and the API says what really happened.
 */
export function useSendEmail() {
  const queryClient = useQueryClient()

  return async (
    applicationId: number,
    draft: Draft,
    { resumeId, followUp }: { resumeId: number | null; followUp: boolean },
  ): Promise<SendOutcome> => {
    const earlier = getAttempt(applicationId)
    const key = earlier && !earlier.unsure ? earlier.key : crypto.randomUUID()
    // Before it goes, so a page closed halfway remembers it too.
    setAttempt(applicationId, { key, unsure: false })
    // This one didn't go out, but what we didn't know about the one before, we still don't.
    const notSent = () => setAttempt(applicationId, earlier?.unsure ? earlier : undefined)
    const settled = () => {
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
      setAttempt(applicationId, undefined)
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
      if (state === 'FAILED') {
        notSent()
        return { state: 'failed', message: 'It wasn’t sent. Try again.', stop: false }
      }
      settled()
      if (state === 'SENT' || state === 'EARLIER_SENT') {
        setAttempt(applicationId, undefined)
        return { state: state === 'SENT' ? 'sent' : 'earlier' }
      }
      setAttempt(applicationId, { key, unsure: true })
      return { state: 'maybe' }
    } catch (error) {
      if (!surelyNotSent(error)) {
        return {
          state: 'unclear',
          message:
            'No answer came, so JobBear can’t tell if it went out. Send it again to find out: it never goes twice.',
          stop: true,
        }
      }
      notSent()
      const detail = error instanceof ApiError ? error.detail : undefined
      if (detail === 'not_due') return { state: 'not_due' }
      if (detail === 'not_connected') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mailbox.all })
        return {
          state: 'failed',
          message: 'Google no longer lets JobBear send. Connect Gmail again.',
          stop: true,
        }
      }
      return {
        state: 'failed',
        message:
          detail === 'not_sent'
            ? 'Gmail didn’t take it, so it wasn’t sent. Try again.'
            : errorMessage(error, 'It wasn’t sent. Try again.'),
        stop: hasStatus(error, 429),
      }
    }
  }
}
