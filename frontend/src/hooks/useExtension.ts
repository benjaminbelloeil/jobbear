import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { askExtension, type ExtensionAnswer, installedExtension } from '../lib/extensionBridge'
import { isDemo } from '../mode'
import { fromApiOrDemo } from './demoQuery'

export interface ExtensionConnection {
  id: number
  created_at: string
}

/** GET /extension/connections: the browsers whose extension may save jobs here. */
export function useExtensionConnections() {
  return useQuery({
    queryKey: queryKeys.extension.connections(),
    ...fromApiOrDemo(
      (signal) => api.get<ExtensionConnection[]>('/extension/connections', { signal }),
      () => [],
    ),
  })
}

/** Let the extension holding the key with this hash save jobs, and tell it so. */
async function accept(answer: ExtensionAnswer | null) {
  if (!answer?.offer) return answer
  await api.post<ExtensionConnection>('/extension/connections', { key_hash: answer.offer })
  return askExtension('connected')
}

/**
 * This browser's own extension. Signed in with the extension just installed, it connects by
 * itself: Layout mounts this on every page. After a Disconnect it stays that way until the user
 * presses Connect. `data` is null without the extension.
 */
export function useThisBrowser() {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: queryKeys.extension.here(),
    queryFn: async () => {
      const first = await askExtension('hello')
      const answer = await accept(first)
      if (first?.offer) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.extension.connections() })
      }
      return answer
    },
    enabled: !isDemo() && installedExtension() !== null,
    staleTime: Infinity,
    retry: false,
  })
}

/** The Connect button: a new key, stored at once. */
export function useConnectThisBrowser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const answer = await accept(await askExtension('connect'))
      if (!answer?.email) throw new Error('The extension did not answer')
      return answer
    },
    onSuccess: (answer) => {
      queryClient.setQueryData(queryKeys.extension.here(), answer)
      void queryClient.invalidateQueries({ queryKey: queryKeys.extension.connections() })
    },
  })
}

/** DELETE /extension/connections/{id}: its key stops working at once. */
export function useDisconnectExtension() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api.delete(`/extension/connections/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.extension.all }),
  })
}
