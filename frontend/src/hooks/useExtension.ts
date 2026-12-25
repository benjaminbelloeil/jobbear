import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { fromApiOrDemo } from './demoQuery'

export interface ExtensionConnection {
  id: number
  created_at: string
}

/** GET /extension/connections: the browsers whose extension may save jobs here. */
export function useExtensionConnections() {
  return useQuery({
    queryKey: queryKeys.extension.all,
    ...fromApiOrDemo(
      (signal) => api.get<ExtensionConnection[]>('/extension/connections', { signal }),
      () => [],
    ),
  })
}

/** POST /extension/connections: let the extension holding this key save jobs. */
export function useConnectExtension() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (keyHash: string) =>
      api.post<ExtensionConnection>('/extension/connections', { key_hash: keyHash }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.extension.all }),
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
