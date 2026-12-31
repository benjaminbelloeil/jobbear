import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { makeApplication } from '../test/fixtures'
import { useNoContact } from './useMutations'

afterEach(() => vi.restoreAllMocks())

it('does not say it about a company the application moved to meanwhile', async () => {
  let save: (answer: unknown) => void = () => {}
  vi.spyOn(api, 'post').mockReturnValue(new Promise((resolve) => (save = resolve)))
  const client = new QueryClient()
  const app = makeApplication({ id: 1, company_id: 7 })
  const contact = queryKeys.applications.contact(1)
  const theirs = { address: 'ana@new.example', source: 'EMAIL', page: null, none_exists: false }
  client.setQueryData(queryKeys.applications.detail(1), app)
  const { result } = renderHook(() => useNoContact(app), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  act(() => result.current.mutate(true))
  await waitFor(() => expect(api.post).toHaveBeenCalled())
  client.setQueryData(queryKeys.applications.detail(1), { ...app, company_id: 8 })
  client.setQueryData(contact, theirs)
  save({ address: null, source: null, page: null, none_exists: true })
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(client.getQueryData(contact)).toEqual(theirs)
  expect(client.getQueryState(contact)?.isInvalidated).toBe(true)
})

it('marks the company on the page, not one kept from an earlier visit', async () => {
  const none = { address: null, source: null, page: null, none_exists: true }
  vi.spyOn(api, 'post').mockResolvedValue(none)
  const client = new QueryClient()
  const app = makeApplication({ id: 1, company_id: 8 })
  client.setQueryData(queryKeys.applications.detail(1), { ...app, company_id: 7 })
  client.setQueryData(queryKeys.followUps.all, [{ application: app, contact: {} }])
  const { result } = renderHook(() => useNoContact(app), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
  act(() => result.current.mutate(true))
  await waitFor(() => expect(result.current.isSuccess).toBe(true))
  expect(client.getQueryData(queryKeys.followUps.all)).toMatchObject([
    { contact: { none_exists: true } },
  ])
})
