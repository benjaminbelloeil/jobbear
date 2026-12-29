import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { makeApplication } from '../test/fixtures'
import { useApplication } from './useApplications'
import { useFollowedUp, useUpdateApplication } from './useMutations'

afterEach(() => vi.restoreAllMocks())

const client = new QueryClient()
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
)

it('keeps the saved follow-up when an older read answers late', async () => {
  const old = makeApplication({ id: 1, followed_up_at: null })
  const saved = { ...old, followed_up_at: '2026-12-29T10:00:00Z' }
  let answer: (app: unknown) => void = () => {}
  vi.spyOn(api, 'get').mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  vi.spyOn(api, 'post').mockResolvedValue(saved)
  client.setQueryData(queryKeys.applications.detail(1), old, { updatedAt: 1 })
  const { result } = renderHook(() => ({ app: useApplication(1), sent: useFollowedUp(1) }), {
    wrapper,
  })
  expect(result.current.app.isFetching).toBe(true)
  await act(() => result.current.sent.mutateAsync(undefined))
  await act(async () => {
    answer(old)
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(result.current.app.data?.followed_up_at).toBe(saved.followed_up_at)
})

it('looks for the address again when the company changes', async () => {
  vi.spyOn(api, 'patch').mockResolvedValue(makeApplication({ id: 1 }))
  const contact = queryKeys.applications.contact(1)
  client.setQueryData(contact, { address: 'ana@nimbus.example' })
  const { result } = renderHook(() => useUpdateApplication(1), { wrapper })
  await act(() => result.current.mutateAsync({ company_id: 2 }))
  expect(client.getQueryState(contact)?.isInvalidated).toBe(true)
})
