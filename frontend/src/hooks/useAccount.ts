import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, tokenStorage } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { Account } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /account: your email, name and when you joined. */
export function useAccount() {
  return useQuery({
    queryKey: queryKeys.account.all,
    ...fromApiOrDemo(
      (signal) => api.get<Account>('/account', { signal }),
      () => demoApi.account(),
    ),
  })
}

/** PATCH /account: change your name (null clears it). */
export function useUpdateAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: isDemo()
      ? (name: string | null) => Promise.resolve().then(() => demoApi.updateAccount(name))
      : (name: string | null) => api.patch<Account>('/account', { name }),
    onSuccess: (saved) => queryClient.setQueryData(queryKeys.account.all, saved),
  })
}

/**
 * GET /account/export, saved as a file. A mutation, not a query: it runs when asked, and
 * the answer (every email you forwarded) must not sit in the query cache.
 *
 * Fetched here rather than linked to: a plain <a href> can't send the sign-in token.
 */
export function useExportData() {
  return useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const data = isDemo() ? demoApi.exportData() : await api.get<unknown>('/account/export')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `jobbear-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(url)
    },
  })
}

/**
 * POST /account/delete, then sign out: the token's account no longer exists.
 *
 * A full page load, not a router navigation: the route guard sees the token go and would
 * win with "sign in", for an account that's gone. It also clears everything in memory.
 */
export function useDeleteAccount() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (confirmEmail: string) =>
      api.post<void>('/account/delete', { confirm_email: confirmEmail }),
    onSuccess: () => {
      tokenStorage.clear()
      queryClient.clear()
      window.location.replace('/')
    },
  })
}
