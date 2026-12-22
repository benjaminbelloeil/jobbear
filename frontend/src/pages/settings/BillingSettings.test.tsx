import { fireEvent, screen } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import AccessBanner from '../../components/AccessBanner'
import { accessNotice, daysLeft } from '../../lib/passes'
import { LocationProbe, mockFetch, renderWithProviders } from '../../test/utils'
import type { Billing } from '../../types'
import BillingSettings from './BillingSettings'

const DAY = 24 * 60 * 60 * 1000
const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString()

function billing(overrides: Partial<Billing> = {}): Billing {
  return {
    enabled: true,
    hosted: true,
    operator: false,
    state: 'trial',
    trial_ends_at: inDays(5),
    pass_ends_at: null,
    access_until: inDays(5),
    can_buy: true,
    purchases: [],
    ...overrides,
  }
}

describe('passes helpers', () => {
  it('rounds days left up and never below zero', () => {
    const now = Date.parse('2026-12-17T12:00:00Z')
    expect(daysLeft('2026-12-17T13:00:00Z', now)).toBe(1)
    expect(daysLeft('2026-12-10T12:00:00Z', now)).toBe(0)
  })

  it('warns three days out, says ended when expired, and stays quiet otherwise', () => {
    expect(accessNotice(billing({ access_until: inDays(10) }))).toBeNull()
    expect(accessNotice(billing({ access_until: inDays(2.5) }))).toEqual({ tone: 'soon', days: 3 })
    expect(accessNotice(billing({ state: 'expired' }))).toEqual({ tone: 'ended' })
    expect(accessNotice(billing({ state: 'unlimited' }))).toBeNull()
  })
})

describe('BillingSettings', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('shows the trial and both passes', async () => {
    mockFetch({ 'GET /billing': { body: billing() } })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText(/Free trial: 5 days left/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buy 30 days' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Buy 90 days' })).toBeEnabled()
  })

  it('asks the API for a checkout of the chosen pass', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const fetchMock = mockFetch({
      'GET /billing': { body: billing() },
      'POST /billing/checkout': { body: { url: 'https://sandbox.polar.sh/checkout/x' } },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    fireEvent.click(await screen.findByRole('button', { name: 'Buy 90 days' }))

    await vi.waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://sandbox.polar.sh/checkout/x'),
    )
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ kind: 'pass_90' })
  })

  it('says nothing was charged when the checkout fails', async () => {
    mockFetch({
      'GET /billing': { body: billing() },
      'POST /billing/checkout': { status: 502, body: { detail: 'Polar did not answer.' } },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    fireEvent.click(await screen.findByRole('button', { name: 'Buy 30 days' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was charged')
  })

  it('has nothing to sell on a self-hosted server', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'unlimited', can_buy: false }) } })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText(/No pass needed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Buy/ })).not.toBeInTheDocument()
  })

  it('confirms the pass once the payment has landed', async () => {
    const purchase = {
      id: 1,
      kind: 'pass_30' as const,
      days: 30,
      amount: 1200,
      currency: 'usd',
      starts_at: inDays(5),
      ends_at: inDays(35),
      created_at: new Date().toISOString(),
      refunded_at: null,
    }
    mockFetch({
      'GET /billing': {
        body: billing({ state: 'pass', access_until: inDays(35), purchases: [purchase] }),
      },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing&checkout=success' })

    expect(await screen.findByText('Pass added.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Past passes' })).toBeInTheDocument()
    expect(screen.getByText(/\$12.00/)).toBeInTheDocument()
  })
})

describe('BillingSettings return URL', () => {
  beforeEach(() => tokenStorage.set('t'))

  it("drops Polar's customer_session_token and keeps the rest", async () => {
    mockFetch({ 'GET /billing': { body: billing() } })
    renderWithProviders(
      <>
        <BillingSettings />
        <LocationProbe />
      </>,
      { route: '/settings?tab=billing&checkout=success&customer_session_token=secret' },
    )

    await vi.waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(
        '/settings?tab=billing&checkout=success',
      ),
    )
    expect(screen.getByTestId('location')).not.toHaveTextContent('secret')
  })
})

describe('AccessBanner', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('says the account is read-only once access has ended', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'expired', access_until: inDays(-1) }) } })
    renderWithProviders(<AccessBanner />, { route: '/dashboard' })

    expect(await screen.findByRole('status')).toHaveTextContent('free trial has ended')
    expect(screen.getByRole('link', { name: 'Buy a pass' })).toHaveAttribute(
      'href',
      '/settings?tab=billing',
    )
  })

  it('stays hidden on the Billing tab itself', async () => {
    const fetchMock = mockFetch({ 'GET /billing': { body: billing({ state: 'expired' }) } })
    renderWithProviders(<AccessBanner />, { route: '/settings?tab=billing' })

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
