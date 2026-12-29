import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import Dashboard from './Dashboard'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('keeps "Coming up" and its calendar link while the dates are loading', async () => {
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/stats/summary')
      return Promise.resolve({
        total: 3,
        by_status: {},
        response_rate: 0,
        oa_rate: 0,
        interview_rate: 0,
        avg_days_to_first_response: 0,
      })
    if (path === '/applications') return Promise.resolve({ items: [], total: 0 })
    // The calendar, and everything else this test doesn't need, never answers.
    return new Promise(() => {})
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/Nothing waiting on you/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Coming up' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '/calendar')
})
