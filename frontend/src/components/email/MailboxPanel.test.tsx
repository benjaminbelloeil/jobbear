import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { api, ApiError } from '../../api/client'
import MailboxPanel from './MailboxPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('says so when it doesn’t load, and tries again', async () => {
  let offline = true
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/billing') return Promise.resolve({ state: 'pass' })
    if (!offline)
      return Promise.resolve({
        providers: ['gmail'],
        mailboxes: [{ id: 1, provider: 'gmail', email: 'sam@gmail.example' }],
      })
    offline = false
    return Promise.reject(new Error('offline'))
  })
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <MailboxPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('sam@gmail.example')).toBeVisible()
})

it('offers a pass when it ended before connecting', async () => {
  let state = 'pass'
  vi.spyOn(api, 'get').mockImplementation((path) =>
    Promise.resolve(
      path === '/billing'
        ? { state, can_start_trial: false }
        : { providers: ['gmail'], mailboxes: [] },
    ),
  )
  vi.spyOn(api, 'post').mockImplementation(() => {
    state = 'free'
    return Promise.reject(new ApiError(402, 'Sending from JobBear needs a pass.'))
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MailboxPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Gmail' }))
  expect(await screen.findByRole('link', { name: 'See passes' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Connect Gmail' })).not.toBeInTheDocument()
})
