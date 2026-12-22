import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import type { Billing, Preferences } from '../types'
import Settings from './Settings'

const prefs: Preferences = {
  weekly_goal: 35,
  weekly_goal_chosen: false,
  ghosted_after_days: 21,
  auto_update_above: 80,
  follow_up_after_days: 7,
  blocked_senders: [],
  onboarding_completed_at: null,
}

const billing = (overrides: Partial<Billing> = {}): { body: Billing } => ({
  body: {
    enabled: true,
    hosted: true,
    operator: false,
    state: 'trial',
    trial_ends_at: '2026-12-24T12:00:00Z',
    pass_ends_at: null,
    access_until: '2026-12-24T12:00:00Z',
    can_buy: true,
    purchases: [],
    ...overrides,
  },
})

beforeEach(() => {
  tokenStorage.set('t')
})

describe('Settings', () => {
  it('saves the tracking settings instead of pointing at a file on the server', async () => {
    const saved = vi.fn()
    let stored = prefs // the page re-reads after saving, so the mock has to remember
    mockFetch({
      'GET /billing': billing(),
      'GET /preferences': () => ({ body: stored }),
      'PATCH /preferences': (body) => {
        saved(body)
        stored = { ...stored, ...(body as object) }
        return { body: stored }
      },
    })
    renderWithProviders(<Settings />, { route: '/settings?tab=tracking' })

    const days = await screen.findByRole('slider', { name: 'Mark as ghosted after' })
    expect(days).toHaveValue('21')
    expect(days).toBeEnabled()
    const button = screen.getByRole('button', { name: 'Save changes' })
    expect(button).toHaveAttribute('aria-disabled', 'true')

    fireEvent.change(days, { target: { value: '30' } })
    fireEvent.click(button)

    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(saved).toHaveBeenCalledWith({
      follow_up_after_days: 7,
      ghosted_after_days: 30,
      auto_update_above: 80,
    })
    expect(document.body).not.toHaveTextContent('.env')
  })

  it('says so when saving fails, and keeps the choice', async () => {
    mockFetch({
      'GET /billing': billing(),
      'GET /preferences': { body: prefs },
      'PATCH /preferences': { status: 500 },
    })
    renderWithProviders(<Settings />, { route: '/settings?tab=tracking' })
    const sure = await screen.findByRole('slider', { name: 'Only when the AI is at least' })
    fireEvent.change(sure, { target: { value: '95' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText(/changes weren’t saved/)).toHaveAttribute('role', 'alert')
    expect(sure).toHaveValue('95')
  })

  it('keeps the server Status tab from customers', async () => {
    mockFetch({ 'GET /billing': billing(), 'GET /preferences': { body: prefs } })
    renderWithProviders(<Settings />, { route: '/settings?tab=goals' })
    await screen.findByRole('spinbutton', { name: 'Applications a week' })
    await waitFor(() =>
      expect(screen.queryByRole('tab', { name: 'Status' })).not.toBeInTheDocument(),
    )
  })

  it('shows Status to whoever runs the server', async () => {
    mockFetch({
      'GET /billing': billing({ operator: true }),
      'GET /preferences': { body: prefs },
    })
    renderWithProviders(<Settings />, { route: '/settings?tab=goals' })
    await screen.findByRole('spinbutton', { name: 'Applications a week' })
    expect(await screen.findByRole('tab', { name: 'Status' })).toBeInTheDocument()
  })
})
