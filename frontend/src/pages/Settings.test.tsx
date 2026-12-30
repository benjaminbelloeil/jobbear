import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import type { Billing, Preferences } from '../types'
import Settings from './Settings'

const prefs: Preferences = {
  weekly_goal: 35,
  weekly_goal_chosen: false,
  time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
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
    trial_started_at: '2026-12-01T00:00:00Z',
    trial_ends_at: '2026-12-24T12:00:00Z',
    can_start_trial: false,
    paused_at: null,
    pauses_left: 0,
    can_pause: false,
    pass_ends_at: null,
    access_until: '2026-12-24T12:00:00Z',
    can_buy: true,
    founding_price: false,
    can_auto_renew: false,
    renewal: null,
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

    expect(await screen.findByText('Saved')).toBeInTheDocument()
    expect(saved).toHaveBeenCalledWith({ ghosted_after_days: 30 })
    expect(document.body).not.toHaveTextContent('.env')
  })

  it('keeps edits while you move between tabs, and one save covers both', async () => {
    const saved = vi.fn()
    mockFetch({
      'GET /billing': billing(),
      'GET /preferences': { body: prefs },
      'PATCH /preferences': (body) => {
        saved(body)
        return { body: { ...prefs, ...(body as object) } }
      },
    })
    renderWithProviders(<Settings />, { route: '/settings?tab=goals' })
    await screen.findByRole('spinbutton', { name: 'Applications a week' })
    fireEvent.click(screen.getByRole('button', { name: 'One more a week' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Tracking' }))
    const days = await screen.findByRole('slider', { name: 'Mark as ghosted after' })
    fireEvent.change(days, { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith({ weekly_goal: 36, ghosted_after_days: 30 }),
    )
  })

  it('keeps a name you typed but haven’t saved while you move between tabs', async () => {
    mockFetch({
      'GET /billing': billing(),
      'GET /preferences': { body: prefs },
      'GET /account': {
        body: { email: 'alex@example.com', name: 'Alex', created_at: '2026-12-17T09:00:00Z' },
      },
    })
    renderWithProviders(<Settings />, { route: '/settings' })
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Alex Kim' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Tracking' }))
    await screen.findByRole('slider', { name: 'Mark as ghosted after' })
    fireEvent.click(screen.getByRole('tab', { name: 'Account' }))
    expect(await screen.findByLabelText('Name')).toHaveValue('Alex Kim')
  })

  it('won’t save an empty goal', async () => {
    const fetchMock = mockFetch({ 'GET /billing': billing(), 'GET /preferences': { body: prefs } })
    renderWithProviders(<Settings />, { route: '/settings?tab=goals' })
    const goal = await screen.findByRole('spinbutton', { name: 'Applications a week' })
    fireEvent.click(screen.getByRole('button', { name: 'One more a week' }))
    fireEvent.change(goal, { target: { value: '' } })
    const button = screen.getByRole('button', { name: 'Save changes' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(button)
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false)
    fireEvent.blur(goal) // goes back to the last goal that made sense
    expect(goal).toHaveValue(36)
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
