import { fireEvent, screen } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import type { Billing, Renewal } from '../types'
import RenewalToast from './RenewalToast'

const DAY = 24 * 60 * 60 * 1000
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString()

function serve(renewal: Partial<Renewal> | null) {
  const billing: Billing = {
    enabled: true,
    hosted: true,
    operator: false,
    state: 'pass',
    trial_started_at: '2026-12-01T00:00:00Z',
    trial_ends_at: inDays(-30),
    can_start_trial: false,
    paused_at: null,
    pauses_left: 0,
    can_pause: false,
    pass_ends_at: inDays(5),
    access_until: inDays(5),
    can_buy: true,
    founding_price: false,
    can_auto_renew: true,
    purchases: [],
    renewal: renewal && {
      kind: 'pass_30',
      state: 'on',
      amount: 1200,
      currency: 'usd',
      next_charge_at: inDays(5),
      ...renewal,
    },
  }
  return mockFetch({ 'GET /billing': { body: billing } })
}

const show = (route = '/dashboard') => renderWithProviders(<RenewalToast />, { route })

beforeEach(() => {
  localStorage.clear()
  tokenStorage.set('token')
})

it('says how much is charged and where to cancel', async () => {
  serve({})
  show()
  expect(await screen.findByText(/Your pass renews on/)).toBeInTheDocument()
  expect(screen.getByText(/\$12\.00 \(plus tax in the US, Canada and India\)/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Manage or cancel' })).toHaveAttribute(
    'href',
    '/settings?tab=billing',
  )
})

it('stays closed for this charge, and comes back for the next one', async () => {
  serve({})
  const first = show()
  fireEvent.click(await screen.findByRole('button', { name: 'Close renewal notice' }))
  expect(screen.queryByRole('status')).toBeNull()
  first.unmount()

  const again = show()
  await new Promise((done) => setTimeout(done, 50))
  expect(screen.queryByRole('status')).toBeNull()
  again.unmount()

  serve({ next_charge_at: inDays(7) })
  show()
  expect(await screen.findByRole('status')).toBeInTheDocument()
})

it.each([
  ['renewal is off', null, '/dashboard'],
  ['it was cancelled', { state: 'canceled' as const }, '/dashboard'],
  ['the charge is more than a week away', { next_charge_at: inDays(9) }, '/dashboard'],
  ['the Billing tab is open', {}, '/settings?tab=billing'],
])('shows nothing when %s', async (_why, renewal, route) => {
  const fetch = serve(renewal)
  show(route)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  await new Promise((done) => setTimeout(done, 50))
  expect(screen.queryByRole('status')).toBeNull()
})
