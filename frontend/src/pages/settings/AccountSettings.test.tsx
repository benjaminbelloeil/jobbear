import { useState } from 'react'

import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { mockFetch, renderWithProviders } from '../../test/utils'
import type { Account, Billing } from '../../types'
import AccountSettings from './AccountSettings'
import { NameDraftContext } from './draft'

/** The tab with what the Settings page gives it. */
function AccountTab() {
  return (
    <NameDraftContext value={useState<string>()}>
      <AccountSettings />
    </NameDraftContext>
  )
}

const account: Account = {
  email: 'alex@example.com',
  name: null,
  created_at: '2026-12-17T09:00:00Z',
}
const summary = {
  total: 12,
  by_status: {},
  response_rate: 0.25,
  oa_rate: 0,
  interview_rate: 0.083,
  avg_days_to_first_response: null,
}
const routes = { 'GET /account': { body: account }, 'GET /stats/summary': { body: summary } }

beforeEach(() => {
  tokenStorage.set('t')
})

describe('Settings → Account', () => {
  it('shows the real account and numbers, never the sample person', async () => {
    mockFetch(routes)
    renderWithProviders(<AccountTab />)
    expect((await screen.findAllByText('alex@example.com')).length).toBeGreaterThan(0)
    expect(await screen.findByText('12')).toBeInTheDocument()
    expect(screen.getByText('25%')).toBeInTheDocument()
    expect(screen.getByText('8%')).toBeInTheDocument()
    expect(screen.queryByText('Sam Keller')).not.toBeInTheDocument()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('saves a name', async () => {
    const saved = vi.fn()
    mockFetch({
      ...routes,
      'PATCH /account': (body) => {
        saved(body)
        return { body: { ...account, name: 'Alex Kim' } }
      },
    })
    renderWithProviders(<AccountTab />)
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' Alex Kim ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Alex Kim')).toBeInTheDocument()
    expect(saved).toHaveBeenCalledWith({ name: 'Alex Kim' })
  })

  it('deletes only after the email is typed, then signs out on the landing page', async () => {
    const deleted = vi.fn()
    const leave = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace: leave })
    mockFetch({
      ...routes,
      'POST /account/delete': (body) => {
        deleted(body)
        return { status: 204 }
      },
    })
    renderWithProviders(<AccountTab />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }))
    const confirm = screen.getByRole('button', { name: 'Delete everything' })
    fireEvent.click(confirm)
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'wrong@x.com' } })
    fireEvent.click(confirm)
    expect(deleted).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/to confirm/), {
      target: { value: 'Alex@example.com' },
    })
    fireEvent.click(confirm)
    await waitFor(() => expect(tokenStorage.get()).toBeNull())
    expect(deleted).toHaveBeenCalledWith({ confirm_email: 'alex@example.com' })
    expect(leave).toHaveBeenCalledWith('/')
  })

  describe('without a pass', () => {
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
    const billing = (overrides: Partial<Billing> = {}): Billing => ({
      enabled: true,
      hosted: true,
      operator: false,
      state: 'trial',
      trial_started_at: '2026-12-01T00:00:00Z',
      trial_ends_at: inDays(5),
      can_start_trial: false,
      paused_at: null,
      pauses_left: 0,
      can_pause: false,
      pass_ends_at: null,
      access_until: inDays(5),
      can_buy: true,
      founding_price: true,
      can_auto_renew: true,
      renewal: null,
      purchases: [],
      ...overrides,
    })

    it.each(['trial', 'free'] as const)('offers both passes (%s)', async (state) => {
      const asked = vi.fn()
      vi.stubGlobal('location', { ...window.location, assign: vi.fn() })
      mockFetch({
        ...routes,
        'GET /billing': { body: billing({ state }) },
        'POST /billing/checkout': (body) => {
          asked(body)
          return { body: { url: 'https://polar.sh/checkout/x' } }
        },
      })
      renderWithProviders(<AccountTab />)
      expect(await screen.findByText('Founding price $9, regular price $12')).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Buy 90 days' }))
      await waitFor(() => expect(asked).toHaveBeenCalledWith({ kind: 'pass_90', currency: 'usd' }))
    })

    it.each([
      ['a pass is active', { state: 'pass' }],
      ['the account never needs one', { state: 'unlimited' }],
      ['passes aren’t on sale', { can_buy: false }],
      [
        'automatic renewal will start one',
        {
          renewal: {
            kind: 'pass_30',
            state: 'on',
            amount: 1200,
            currency: 'usd',
            next_charge_at: inDays(4),
          },
        },
      ],
    ] satisfies [string, Partial<Billing>][])('offers nothing when %s', async (_why, overrides) => {
      const asked = vi.fn()
      mockFetch({
        ...routes,
        'GET /billing': () => {
          asked()
          return { body: billing(overrides) }
        },
      })
      renderWithProviders(<AccountTab />)
      await screen.findByRole('button', { name: 'Save name' })
      await waitFor(() => expect(asked).toHaveBeenCalled())
      expect(screen.queryByRole('button', { name: /^(Buy|Renew) \d/ })).not.toBeInTheDocument()
    })
  })
})
