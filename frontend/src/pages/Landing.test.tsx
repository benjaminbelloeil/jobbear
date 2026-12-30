import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test } from 'vitest'

import Landing from './Landing'

function renderLanding() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('every "Start free" button opens the sign-up page', () => {
  renderLanding()
  const buttons = screen.getAllByRole('link', { name: 'Start free' })
  expect(buttons.length).toBeGreaterThan(1)
  for (const button of buttons) expect(button).toHaveAttribute('href', '/login?new')
})

test('the top of the page offers "Start free", and the install commands come after the plans', () => {
  renderLanding()
  const hero = screen.getByRole('heading', { level: 1 }).closest('section')!
  expect(within(hero).getByRole('link', { name: 'Start free' })).toBeInTheDocument()
  expect(within(hero).queryByText(/git clone/)).not.toBeInTheDocument()

  const install = screen.getByText(/git clone/)
  const lastPlan = screen.getByRole('heading', { name: 'Self-hosted' })
  expect(lastPlan.compareDocumentPosition(install) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('people who already have an account can still sign in from the header', () => {
  renderLanding()
  const header = screen.getByRole('navigation', { name: 'Site' })
  expect(within(header).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
})

test('sending follow-ups is listed in both passes', () => {
  renderLanding()
  for (const name of ['Hunt Pass', 'Season Pass']) {
    const card = screen.getByRole('heading', { name }).closest('article')!
    expect(within(card).getByText(/Send follow-ups from your own Gmail/)).toBeInTheDocument()
  }
})
