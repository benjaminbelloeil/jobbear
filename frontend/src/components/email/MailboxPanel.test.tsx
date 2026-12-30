import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '../../api/client'
import MailboxPanel from './MailboxPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('says so when it doesn’t load, and tries again', async () => {
  let offline = true
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/billing') return Promise.resolve({ state: 'pass' })
    if (!offline) return Promise.resolve({ available: true, email: 'sam@gmail.example' })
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
