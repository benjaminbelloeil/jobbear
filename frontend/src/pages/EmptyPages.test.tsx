import { screen } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import Calendar from './Calendar'
import Dashboard from './Dashboard'

/** A new account sees the real pages at zero, with the next step, not a blank screen. */
describe('Pages before the first application', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('keeps the week on the calendar', async () => {
    mockFetch({ 'GET /calendar': { body: { events: [], questions: [] } } })
    renderWithProviders(<Calendar />, { route: '/calendar' })
    expect(await screen.findByText('Nothing scheduled yet')).toBeInTheDocument()
    expect(screen.getByText('Today')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next week' })).toBeInTheDocument()
  })

  it('keeps the dashboard, with a way to start', async () => {
    mockFetch({
      'GET /stats/summary': {
        body: {
          total: 0,
          by_status: {},
          response_rate: 0,
          interview_rate: 0,
          ghosted_rate: 0,
          avg_days_to_first_response: null,
        },
      },
      'GET /applications': { body: { items: [], total: 0, page: 1, page_size: 100 } },
    })
    renderWithProviders(<Dashboard />)
    expect(await screen.findByText('Add the first job you applied to')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add an application' })).toHaveAttribute(
      'href',
      '/applications/new',
    )
    // No 0% rates: nothing has gone badly yet.
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Needs you' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Going quiet' })).toBeInTheDocument()
  })
})
