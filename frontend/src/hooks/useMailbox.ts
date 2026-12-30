import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { useLocation } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { leaveToConnect } from '../auth/connectMailbox'
import { errorMessage, hasStatus } from '../lib/apiErrors'
import type { Draft } from '../lib/emailDraft'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import {
  LOOK_FOR_EARLIER,
  lookInSent,
  MAILBOX_NAMES,
  type PasswordProvider,
} from '../lib/mailboxChoice'
import type {
  ApplicationContact,
  DueFollowUp,
  Mailbox,
  MailProvider,
  OutgoingEmail,
} from '../types'
import { fromApiOrDemo } from './demoQuery'

/** An API from before Outlook doesn't list the providers, for the minutes a deploy takes. */
export const readMailbox = (mailbox: Mailbox): Mailbox => ({
  ...mailbox,
  providers: mailbox.providers ?? [],
})

/** GET /mailbox: whether this server can send, and the address you connected. */
export function useMailbox() {
  return useQuery({
    queryKey: queryKeys.mailbox.all,
    ...fromApiOrDemo(
      async (signal) => readMailbox(await api.get<Mailbox>('/mailbox', { signal })),
      () => demoApi.mailbox(),
    ),
  })
}

/** Go to Google or Microsoft to connect a mailbox, and come back to this page. */
export function useConnectMailbox() {
  const queryClient = useQueryClient()
  const { pathname, search, hash } = useLocation()
  return useMutation({
    mutationFn: async (provider: Exclude<MailProvider, PasswordProvider>) => {
      if (isDemo()) {
        queryClient.setQueryData(queryKeys.mailbox.all, demoApi.connectMailbox(provider))
        return
      }
      const begun = await api.post<{ url: string; flow: string }>('/mailbox/connect/start', {
        provider,
      })
      if (!leaveToConnect(begun, `${pathname}${search}${hash}`)) {
        throw new Error('storage')
      }
    },
    // The pass ended while this page was open: show what to do about it.
    onError: (error) => {
      if (hasStatus(error, 402)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.billing.all })
      }
    },
  })
}

/** POST /mailbox/connect/password: iCloud and Yahoo, checked by logging in once. */
export function useConnectPassword() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (login: { provider: PasswordProvider; email: string; password: string }) =>
      isDemo()
        ? Promise.resolve(demoApi.connectMailbox(login.provider))
        : api.post<Mailbox>('/mailbox/connect/password', login),
    // Not kept after the form is gone: it holds the password.
    gcTime: 0,
    onSuccess: (mailbox) => queryClient.setQueryData(queryKeys.mailbox.all, mailbox),
    onError: (error) => {
      if (hasStatus(error, 402)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.billing.all })
      }
    },
  })
}

/** DELETE /mailbox: forget it. With Gmail, also give the permission back to Google. */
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
  | { state: 'earlier' | 'not_due' }
  /** `unsureFrom`: tried from more than one mailbox, and any of them may be the one that sent it. */
  | { state: 'sent'; unsureFrom: boolean }
  /** The provider didn't answer. `emailId` is that email, for `afterEmail`. */
  | { state: 'maybe'; emailId: number; message: string }
  /** Not sent: an earlier email to them matters first. Send with it as `afterEmail` to go ahead. */
  | { state: 'ask'; message: string; emailId: number }
  /** Surely didn't go out. `stop`: the next email would fail the same way. */
  | { state: 'failed'; message: string; stop: boolean }
  /**
   * No answer came, and trying again finds out. `givenUp` is said instead of `message` once sending
   * is off, by a pass that ended or a lost connection.
   */
  | { state: 'unclear'; message: string; givenUp: string; stop: boolean }

const noAnswer = (look: string) => `No answer came, so it may have gone out. ${look}.`

const STILL_SENDING: SendOutcome = {
  state: 'unclear',
  message: 'An email to them is still on its way out. Wait two minutes, then try again.',
  givenUp: noAnswer(LOOK_FOR_EARLIER),
  stop: false,
}
const ASK = {
  maybe_sent: `An earlier email to them may have gone out. ${LOOK_FOR_EARLIER} before you send this one.`,
  already_sent: 'You already emailed them in the last day. Send this one only if you want both.',
}

/** The API's question about an earlier email, if that is why it refused. */
function askedAbout(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined
  const detail = error.detail
  if (typeof detail !== 'object' || detail === null || !('reason' in detail)) return undefined
  return detail as { reason: 'still_sending' | keyof typeof ASK; email_id: number }
}

/** The API said no before anything went out. A server that broke halfway proves nothing. */
const surelyNotSent = (error: unknown) =>
  error instanceof ApiError &&
  (error.detail === 'not_sent' || (error.status < 500 && error.status !== 408))

/**
 * Send an email you confirmed. Every email gets its own key and the API sends a key once. So
 * without an answer the same key goes again, and the API says what really happened. If this page is
 * closed and the key is lost, the API still knows, and asks before it sends a second email.
 */
export function useSendEmail() {
  const queryClient = useQueryClient()
  const keys = useRef(new Map<number, { key: string; from: string; unsureFrom: boolean }>())

  return async (
    applicationId: number,
    draft: Draft,
    {
      resumeId,
      followUp,
      afterEmail,
      mailbox,
    }: {
      resumeId: number | null
      followUp: boolean
      /** The earlier email the user was told about before saying yes to this one. */
      afterEmail: number | null
      /** The one the page named when they confirmed. */
      mailbox: Mailbox | undefined
    },
  ): Promise<SendOutcome> => {
    const { provider, email } = mailbox ?? {}
    const name = provider ? MAILBOX_NAMES[provider] : 'Your mailbox'
    // Tried again after no answer: the API tells what became of the first try, which may have gone
    // from another mailbox than this one.
    const before = keys.current.get(applicationId)
    const from = `${provider} ${email}`
    const unsureFrom = before !== undefined && (before.unsureFrom || before.from !== from)
    const look = unsureFrom ? LOOK_FOR_EARLIER : lookInSent(provider)
    const key = before?.key ?? crypto.randomUUID()
    keys.current.set(applicationId, { key, from, unsureFrom })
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
      return { state: 'sent', unsureFrom: false }
    }
    try {
      const { state, email_id } = await api.post<{ state: string; email_id?: number }>(
        `/applications/${applicationId}/send-email`,
        {
          request_key: key,
          ...draft,
          resume_id: resumeId,
          follow_up: followUp,
          after_email: afterEmail,
          mailbox: provider && email ? { provider, email } : null,
        } satisfies OutgoingEmail,
      )
      if (state === 'FAILED') {
        keys.current.delete(applicationId)
        return { state: 'failed', message: 'It wasn’t sent. Try again.', stop: false }
      }
      if (state === 'SENDING') return STILL_SENDING
      settled()
      if (state === 'SENT') return { state: 'sent', unsureFrom }
      if (state === 'EARLIER_SENT') return { state: 'earlier' }
      return { state: 'maybe', emailId: email_id ?? 0, message: noAnswer(look) }
    } catch (error) {
      if (!surelyNotSent(error)) {
        return {
          state: 'unclear',
          message:
            'No answer came, so JobBear can’t tell if it went out. Send it again to find out: it never goes twice.',
          givenUp: noAnswer(look),
          stop: true,
        }
      }
      keys.current.delete(applicationId)
      const detail = error instanceof ApiError ? error.detail : undefined
      const asked = askedAbout(error)
      if (asked) {
        if (asked.reason === 'still_sending') return STILL_SENDING
        return { state: 'ask', message: ASK[asked.reason], emailId: asked.email_id }
      }
      if (detail === 'not_due') return { state: 'not_due' }
      // The pass ended while this page was open: show what to do about it.
      if (hasStatus(error, 402)) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.billing.all })
      }
      if (detail === 'not_connected') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mailbox.all })
        return {
          state: 'failed',
          message: `${name} no longer lets JobBear send. Connect it again.`,
          stop: true,
        }
      }
      if (detail === 'mailbox_changed') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.mailbox.all })
        return {
          state: 'failed',
          message:
            'It wasn’t sent: another mailbox is connected now. Check which one, then send it again.',
          stop: true,
        }
      }
      return {
        state: 'failed',
        message:
          detail === 'not_sent'
            ? `${name} didn’t take it, so it wasn’t sent. Try again.`
            : errorMessage(error, 'It wasn’t sent. Try again.'),
        stop: hasStatus(error, 429) || hasStatus(error, 402),
      }
    }
  }
}
