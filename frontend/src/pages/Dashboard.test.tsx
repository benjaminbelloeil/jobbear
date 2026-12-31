import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '../api/client'
import { makeApplication, makeSummary } from '../test/fixtures'
import type { Application } from '../types'
import Dashboard from './Dashboard'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** The dashboard with these applications, and a calendar that answers when you say so. */
function show(items: Application[]) {
  let answer: (data: unknown) => void = () => {}
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/stats/summary') return Promise.resolve(makeSummary())
    if (path === '/applications') return Promise.resolve({ items, total: items.length })
    if (path === '/calendar') return new Promise((resolve) => (answer = resolve))
    // What this test doesn't need never answers.
    return new Promise(() => {})
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return (events: unknown[]) => act(async () => answer({ events, questions: [] }))
}

it('keeps "Coming up" and its calendar link while the dates are loading', async () => {
  show([])
  expect(await screen.findByText(/Nothing waiting on you/)).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Coming up' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Calendar' })).toHaveAttribute('href', '/calendar')
})

it('keeps the keyboard on its link when the dates arrive and the card moves', async () => {
  const today = new Date().toISOString()
  const calendarArrives = show(
    [1, 2, 3].map((id) =>
      makeApplication({
        id,
        status: 'INTERVIEWING',
        next_action: 'PREPARE_INTERVIEW',
        last_activity_at: today,
      }),
    ),
  )
  const link = await screen.findByRole('link', { name: 'Calendar' })
  link.focus()

  await calendarArrives(
    [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      id,
      kind: 'INTERVIEW',
      title: `Interview ${id}`,
      application_id: id,
      company: 'Acme',
      position: 'Engineer',
      day: '2099-01-05',
      starts_at: '2099-01-05T15:00:00Z',
      ends_at: null,
      link: null,
    })),
  )
  expect(await screen.findByText('Interview 1')).toBeInTheDocument()
  // It took the place of the empty "Going quiet" card.
  expect(screen.queryByRole('heading', { name: 'Going quiet' })).not.toBeInTheDocument()
  expect(link).toHaveFocus()
})

it('says so in the dark card when the quiet applications don’t load', async () => {
  vi.spyOn(api, 'get').mockImplementation((path) => {
    if (path === '/stats/summary') return Promise.resolve(makeSummary())
    if (path === '/applications') return Promise.reject(new Error('down'))
    return new Promise(() => {})
  })
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const card = within(await screen.findByRole('region', { name: 'Going quiet' }))
  // The short version for dark cards, not the pale error panel, which can't be read there.
  expect(await card.findByRole('alert')).toHaveTextContent(
    'Your quiet applications didn’t load. Try again',
  )
})
