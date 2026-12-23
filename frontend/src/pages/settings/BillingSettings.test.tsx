import { fireEvent, screen } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import AccessBanner from '../../components/AccessBanner'
import { accessAfter, accessNotice, accessSpans, daysLeft, firstChargeDate } from '../../lib/passes'
import { LocationProbe, mockFetch, renderWithProviders } from '../../test/utils'
import type { Billing, PassPurchase, Renewal } from '../../types'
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
    founding_price: false,
    can_auto_renew: true,
    renewal: null,
    purchases: [],
    ...overrides,
  }
}

const bought = (overrides: Partial<PassPurchase> = {}): PassPurchase => ({
  id: 1,
  kind: 'pass_30',
  days: 30,
  automatic: false,
  amount: 1200,
  currency: 'usd',
  starts_at: inDays(-20),
  ends_at: inDays(10),
  created_at: inDays(-20),
  refunded_at: null,
  ...overrides,
})

const renewal = (overrides: Partial<Renewal> = {}): Renewal => ({
  kind: 'pass_30',
  state: 'on',
  amount: 1200,
  currency: 'usd',
  next_charge_at: inDays(10),
  ...overrides,
})

describe('passes helpers', () => {
  it('waits for the whole days left before the first charge, or charges today', () => {
    const now = Date.parse('2026-12-22T12:00:00Z')
    const first = (access_until: string) => firstChargeDate(billing({ access_until }), now)
    expect(first('2026-12-25T18:00:00Z')?.toISOString()).toBe('2026-12-25T12:00:00.000Z')
    expect(first('2026-12-23T00:00:00Z')).toBeNull()
    expect(first('2026-12-01T00:00:00Z')).toBeNull()
  })

  it('adds new days after the current ones, or from today once access has ended', () => {
    const now = Date.parse('2026-12-22T12:00:00Z')
    const until = (access_until: string) =>
      accessAfter(billing({ access_until }), 30, now).toISOString()
    expect(until('2026-12-25T12:00:00Z')).toBe('2027-01-24T12:00:00.000Z')
    expect(until('2026-12-01T12:00:00Z')).toBe('2027-01-21T12:00:00.000Z')
  })

  it('leaves refunded passes off the timeline and never draws past the end of access', () => {
    const spans = accessSpans(
      billing({
        trial_ends_at: inDays(-20),
        access_until: inDays(10),
        purchases: [
          bought({ id: 2, starts_at: inDays(10), ends_at: inDays(40), refunded_at: inDays(-1) }),
          // Bought after the refunded one: its row still carries the later dates.
          bought({ id: 3, starts_at: inDays(5), ends_at: inDays(35) }),
          bought(),
        ],
      }),
    )
    expect(spans.map((span) => span.id)).toEqual(['trial', 'pass-1', 'pass-3'])
    expect(Math.max(...spans.map((span) => span.end))).toBeLessThanOrEqual(Date.now() + 10 * DAY)
  })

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
    expect(accessNotice(billing({ access_until: inDays(2.5), renewal: renewal() }))).toBeNull()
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

  it('offers to renew once a pass was bought, with what it cost last time', async () => {
    mockFetch({
      'GET /billing': {
        body: billing({ state: 'pass', access_until: inDays(10), purchases: [bought()] }),
      },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByRole('button', { name: 'Renew 30 days' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Renew 90 days' })).toBeEnabled()
    expect(screen.getByText('You paid $12.00 last time')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
  })

  it('doesn’t count a refunded pass in the total', async () => {
    mockFetch({
      'GET /billing': {
        body: billing({
          purchases: [bought(), bought({ id: 2, amount: 2900, refunded_at: inDays(-1) })],
        }),
      },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })
    const total = await screen.findByRole('row', { name: /Total paid/ })
    expect(total).toHaveTextContent('$12.00')
    expect(screen.getByText('Refunded')).toBeInTheDocument()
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
    mockFetch({
      'GET /billing': { body: billing({ enabled: false, state: 'unlimited', can_buy: false }) },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText(/No pass needed/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Buy/ })).not.toBeInTheDocument()
  })

  it('tells the owner of a server that sells passes why they need none', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'unlimited', can_buy: false }) } })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText(/You run this server/)).toBeInTheDocument()
    expect(screen.queryByText(/Billing is off/)).not.toBeInTheDocument()
    expect(screen.queryByText(/aren’t on sale/)).not.toBeInTheDocument()
  })

  it('confirms the pass once the payment has landed', async () => {
    const purchase = {
      id: 1,
      kind: 'pass_30' as const,
      days: 30,
      automatic: false,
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
    expect(screen.getByRole('heading', { name: 'Payments' })).toBeInTheDocument()
    expect(screen.getAllByText('$12.00').length).toBeGreaterThan(0)
  })

  it('shows what the first pass costs, next to the regular price', async () => {
    mockFetch({ 'GET /billing': { body: billing({ founding_price: true }) } })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })
    expect(await screen.findByText('Founding price $9, regular price $12')).toBeInTheDocument()
    expect(screen.getByText('Founding price $19, regular price $29')).toBeInTheDocument()
  })

  it('shows only the regular price once it is gone', async () => {
    mockFetch({ 'GET /billing': { body: billing() } })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })
    expect(await screen.findByText('$12')).toBeInTheDocument()
    expect(screen.queryByText(/founding price/i)).not.toBeInTheDocument()
  })
})

describe('Automatic renewal', () => {
  beforeEach(() => tokenStorage.set('t'))
  const open = (query = '') =>
    renderWithProviders(<BillingSettings />, { route: `/settings?tab=billing${query}` })

  it('is off until you turn it on, and opens Polar for the chosen pass', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const fetchMock = mockFetch({
      'GET /billing': {
        body: billing({ state: 'pass', access_until: inDays(10), purchases: [bought()] }),
      },
      'POST /billing/auto-renew': { body: { url: 'https://sandbox.polar.sh/checkout/r' } },
    })
    open()
    expect(await screen.findByText('Off')).toBeInTheDocument()
    expect(screen.getByText(/nothing is charged until/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /Every 90 days/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on automatic renewal' }))
    await vi.waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://sandbox.polar.sh/checkout/r'),
    )
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ kind: 'pass_90' })
  })

  it('warns that it charges today once the days have run out', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'expired', access_until: inDays(-1) }) } })
    open()
    expect(await screen.findByText(/charges the first pass today/)).toBeInTheDocument()
  })

  it('cancels in one click and can be turned back on', async () => {
    let state: Renewal['state'] = 'on'
    const body = () => billing({ state: 'pass', renewal: renewal({ state }) })
    const fetchMock = mockFetch({
      'GET /billing': () => ({ body: body() }),
      'PATCH /billing/auto-renew': (sent) => {
        state = (sent as { enabled: boolean }).enabled ? 'on' : 'canceled'
        return { body: body() }
      },
    })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel automatic renewal' }))
    expect(await screen.findByText(/You won’t be charged again/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Turn back on' }))
    expect(await screen.findByText('Next charge')).toBeInTheDocument()
    const sent = fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PATCH')
      .map(([, init]) => JSON.parse(String(init?.body)) as unknown)
    expect(sent).toEqual([{ enabled: false }, { enabled: true }])
  })

  it('says nothing changed when cancelling fails', async () => {
    mockFetch({
      'GET /billing': { body: billing({ state: 'pass', renewal: renewal() }) },
      'PATCH /billing/auto-renew': { status: 502, body: { detail: 'Polar did not answer.' } },
    })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel automatic renewal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing changed')
    expect(screen.getByText('On')).toBeInTheDocument()
  })

  it('confirms it is on after Polar, without waiting for a payment', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'pass', renewal: renewal() }) } })
    open('&checkout=renewal')
    expect(await screen.findByText('Automatic renewal is on.')).toBeInTheDocument()
  })

  it('warns that renewals don’t get the founding price', async () => {
    mockFetch({ 'GET /billing': { body: billing({ founding_price: true }) } })
    open()
    expect(await screen.findByText(/Renewals are full price\. To get/)).toBeInTheDocument()
  })

  it('isn’t offered where it isn’t set up', async () => {
    mockFetch({ 'GET /billing': { body: billing({ can_auto_renew: false }) } })
    open()
    expect(await screen.findByRole('button', { name: 'Buy 30 days' })).toBeInTheDocument()
    expect(screen.queryByText('Automatic renewal')).not.toBeInTheDocument()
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
