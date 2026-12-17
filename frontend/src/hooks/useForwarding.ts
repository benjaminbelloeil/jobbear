import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { Forwarding } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** How often the setup page asks "did an email arrive yet?" while it waits. */
const WAITING_POLL_MS = 5000

/**
 * GET /forwarding: the user's private address, Gmail's pending confirmation, newest email.
 *
 * While the setup isn't finished (no email yet), it re-asks every few seconds, so Gmail's
 * confirmation code and then the "it works" tick show up without a reload. Once an email
 * has arrived, or on a server without per-user addresses, it stops.
 */
export function useForwarding() {
  return useQuery({
    queryKey: queryKeys.forwarding.all,
    ...fromApiOrDemo(
      (signal) => api.get<Forwarding>('/forwarding', { signal }),
      () => demoApi.forwarding(),
    ),
    refetchInterval: (query) => {
      const data = query.state.data
      if (isDemo() || !data?.enabled || data.last_email_at) return false
      return WAITING_POLL_MS
    },
  })
}

/** POST /forwarding/rotate: a new address; the old one is refused from then on. */
export function useRotateForwarding() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: isDemo()
      ? () => Promise.resolve().then(() => demoApi.rotateForwarding())
      : () => api.post<Forwarding>('/forwarding/rotate'),
    onSuccess: (data) => queryClient.setQueryData(queryKeys.forwarding.all, data),
  })
}
