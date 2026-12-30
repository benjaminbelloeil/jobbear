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
  const get = vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('offline'))
  get.mockResolvedValueOnce({ available: true, email: 'sam@gmail.example' })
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
