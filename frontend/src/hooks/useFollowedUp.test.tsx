import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { makeApplication } from '../test/fixtures'
import { useApplication, useApplicationContact } from './useApplications'
import { useFollowedUp, useSaveContact, useUpdateApplication } from './useMutations'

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

const CONTACT = { address: null, source: null, page: null, can_search: false }
const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

it('keeps the address you saved when an older read answers late', async () => {
  let answer: (contact: unknown) => void = () => {}
  vi.spyOn(api, 'get').mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  vi.spyOn(api, 'patch').mockResolvedValue({ ...CONTACT, address: 'ana@rd.example' })
  const { result } = renderHook(
    () => ({ contact: useApplicationContact(11), save: useSaveContact(11) }),
    { wrapper },
  )
  await act(() => result.current.save.mutateAsync('ana@rd.example'))
  await act(async () => {
    answer(CONTACT)
    await wait()
  })
  expect(result.current.contact.data?.address).toBe('ana@rd.example')
})

it('tells the company’s other applications about the address you saved', async () => {
  vi.spyOn(api, 'patch').mockResolvedValue({ ...CONTACT, address: 'ana@rd.example' })
  client.setQueryData(queryKeys.applications.contact(12), CONTACT)
  client.setQueryData(queryKeys.applications.contact(13), CONTACT)
  const { result } = renderHook(() => useSaveContact(12), { wrapper })
  await act(() => result.current.mutateAsync('ana@rd.example'))
  const invalidated = (id: number) =>
    client.getQueryState(queryKeys.applications.contact(id))?.isInvalidated
  expect([invalidated(12), invalidated(13)]).toEqual([false, true])
})

it('drops a search for the old company when the company changes', async () => {
  const contact = queryKeys.applications.contact(14)
  let answer: (contact: unknown) => void = () => {}
  let company = 1
  vi.spyOn(api, 'get').mockImplementation(() =>
    Promise.resolve({ ...CONTACT, can_search: company === 1 }),
  )
  // Like the real client, a cancelled request fails instead of answering.
  vi.spyOn(api, 'post').mockImplementation(
    (_path, _body, options) =>
      new Promise((resolve, reject) => {
        answer = resolve
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
  )
  vi.spyOn(api, 'patch').mockImplementation(() => {
    company = 2
    return Promise.resolve(makeApplication({ id: 14 }))
  })
  const { result } = renderHook(
    () => ({ contact: useApplicationContact(14), update: useUpdateApplication(14) }),
    { wrapper },
  )
  await waitFor(() => expect(result.current.contact.isSearching).toBe(true))
  // Known by other means meanwhile, so the search is no longer wanted but still running.
  await act(async () => {
    client.setQueryData(contact, CONTACT)
    await wait()
  })
  await act(() => result.current.update.mutateAsync({ company_id: 2 }))
  await act(async () => {
    answer({ ...CONTACT, address: 'jobs@old.example' })
    await wait()
  })
  expect(result.current.contact.data?.address).toBeNull()
})

it('does not show the old company’s saved address after the company changes', async () => {
  const detail = queryKeys.applications.detail(15)
  const contact = queryKeys.applications.contact(15)
  let answer: (saved: unknown) => void = () => {}
  vi.spyOn(api, 'patch').mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  client.setQueryData(detail, makeApplication({ id: 15, company_id: 1 }))
  const { result } = renderHook(() => useSaveContact(15), { wrapper })
  act(() => result.current.mutate('ana@old.example'))
  client.setQueryData(detail, makeApplication({ id: 15, company_id: 2 }))
  client.setQueryData(contact, { ...CONTACT, address: 'jobs@new.example' })
  await act(async () => {
    answer({ ...CONTACT, address: 'ana@old.example' })
    await wait()
  })
  expect(client.getQueryData(contact)).toMatchObject({ address: 'jobs@new.example' })
})

it('checks the company again after waiting for older reads to stop', async () => {
  const detail = queryKeys.applications.detail(16)
  const contact = queryKeys.applications.contact(16)
  vi.spyOn(api, 'patch').mockResolvedValue({ ...CONTACT, address: 'ana@old.example' })
  client.setQueryData(detail, makeApplication({ id: 16, company_id: 1 }))
  client.setQueryData(contact, { ...CONTACT, address: 'jobs@new.example' })
  vi.spyOn(client, 'cancelQueries').mockImplementation(async () => {
    // The company edit lands during the wait.
    client.setQueryData(detail, makeApplication({ id: 16, company_id: 2 }))
  })
  const { result } = renderHook(() => useSaveContact(16), { wrapper })
  await act(() => result.current.mutateAsync('ana@old.example'))
  expect(client.getQueryData(contact)).toMatchObject({ address: 'jobs@new.example' })
  expect(client.getQueryState(contact)?.isInvalidated).toBe(true)
})
