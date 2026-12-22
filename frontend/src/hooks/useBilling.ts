import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { Billing, PassKind } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** After a checkout, how often to ask "has the payment landed?" (the webhook can lag). */
const AFTER_CHECKOUT_POLL_MS = 3000
/** Stop asking after this long; the page then says the payment is taking longer. */
export const CHECKOUT_WAIT_MS = 2 * 60 * 1000

/**
 * GET /billing: trial or pass, when access ends, and past purchases.
 *
 * `waitingForPayment`: the user just came back from the payment page. Polar tells the
 * backend by webhook, usually within seconds but not before the redirect, so keep asking
 * until a purchase newer than `since` shows up.
 */
export function useBilling({
  waitingForPayment = false,
  waitingForRenewal = false,
  since = 0,
} = {}) {
  return useQuery({
    queryKey: queryKeys.billing.all,
    ...fromApiOrDemo(
      (signal) => api.get<Billing>('/billing', { signal }),
      () => demoApi.billing(),
    ),
    refetchInterval: (query) => {
      if (!(waitingForPayment || waitingForRenewal) || isDemo()) return false
      if (Date.now() - since > CHECKOUT_WAIT_MS) return false
      const landed = waitingForRenewal
        ? query.state.data?.renewal?.state === 'on'
        : hasPurchaseSince(query.state.data, since)
      return landed ? false : AFTER_CHECKOUT_POLL_MS
    },
  })
}

export function hasPurchaseSince(billing: Billing | undefined, since: number): boolean {
  return (billing?.purchases ?? []).some((p) => new Date(p.created_at).getTime() >= since)
}

/**
 * POST /billing/checkout, then leave for the payment page.
 *
 * Nothing changes here until the payment lands: the page we come back to waits for it.
 * The demo has no payment page, so it adds the pass at once and stays.
 */
export function useCheckout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (kind: PassKind) => {
      if (isDemo()) {
        demoApi.buyPass(kind)
        return null
      }
      const { url } = await api.post<{ url: string }>('/billing/checkout', { kind })
      return url
    },
    onSuccess: (url) => {
      if (url) window.location.assign(url)
      else void queryClient.invalidateQueries({ queryKey: queryKeys.billing.all })
    },
  })
}

/**
 * POST /billing/auto-renew, then leave for Polar, where the card is saved. It stays off
 * until that page is finished. The demo turns it on at once.
 */
export function useStartAutoRenew() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (kind: PassKind) => {
      if (isDemo()) {
        demoApi.startAutoRenew(kind)
        return null
      }
      const { url } = await api.post<{ url: string }>('/billing/auto-renew', { kind })
      return url
    },
    onSuccess: (url) => {
      if (url) window.location.assign(url)
      else void queryClient.invalidateQueries({ queryKey: queryKeys.billing.all })
    },
  })
}

/** PATCH /billing/auto-renew: cancel (false), or turn back on before the period ends. */
export function useSetAutoRenew() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (enabled: boolean) =>
      isDemo()
        ? demoApi.setAutoRenew(enabled)
        : api.patch<Billing>('/billing/auto-renew', { enabled }),
    onSuccess: (billing) => queryClient.setQueryData(queryKeys.billing.all, billing),
  })
}

/** POST /billing/portal, then leave for Polar's page to change the card or get receipts. */
export function useBillingPortal() {
  return useMutation({
    mutationFn: async () => (await api.post<{ url: string }>('/billing/portal')).url,
    onSuccess: (url) => window.location.assign(url),
  })
}

/**
 * Is this the hosted app (jobbear.org), where AI and email intake come with the pass?
 *
 * The server says so in GET /billing (`hosted`: it sells passes or hands out personal
 * forwarding addresses). A self-hosted server answers false, and one too old to have
 * /billing answers 404, which means the same. Any other failure leaves the question open:
 * `error` is set, so the page can offer a retry instead of guessing and showing a
 * customer the self-hosting steps.
 */
export function useIsHosted() {
  const { data, error, isPending, refetch } = useBilling()
  const noBilling = error instanceof ApiError && error.status === 404
  return {
    hosted: data?.hosted === true,
    // On a hosted server, only its owner sees how the machine itself is doing.
    isOperator: data?.operator === true || noBilling,
    isPending,
    error: data || noBilling ? null : error,
    refetch,
  }
}
