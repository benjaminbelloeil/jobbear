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
    trial_started_at: inDays(-2),
    trial_ends_at: inDays(5),
    can_start_trial: false,
    paused_at: null,
    pauses_left: 0,
    can_pause: false,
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
        trial_started_at: inDays(-27),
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
    const free = (since: number) => billing({ state: 'free', access_until: inDays(-since) })
    expect(accessNotice(free(1))).toEqual({ tone: 'ended' })
    expect(accessNotice(free(8))).toBeNull() // by then the free plan is just how it is
    expect(accessNotice({ ...free(1), trial_started_at: null })).toBeNull()
    expect(accessNotice(billing({ state: 'paused' }))).toBeNull()
    expect(accessNotice(billing({ state: 'unlimited' }))).toBeNull()
    expect(accessNotice(billing({ access_until: inDays(2.5), renewal: renewal() }))).toBeNull()
  })
})

// Off on the live site until Polar has the peso prices; on here, so the peso path stays tested.
vi.mock('../../lib/currency', async (original) => ({
  ...(await original<typeof import('../../lib/currency')>()),
  PESOS_ON_SALE: true,
}))

describe('BillingSettings', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('shows the trial and both passes', async () => {
    mockFetch({ 'GET /billing': { body: billing() } })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText(/Free trial: 5 days left/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buy 30 days' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Buy 90 days' })).toBeEnabled()
  })

  it('leads with the pass you have and one upgrade, at the price it really costs', async () => {
    mockFetch({
      'GET /billing': {
        body: billing({
          state: 'pass',
          trial_ends_at: inDays(-20),
          access_until: inDays(10),
          purchases: [bought({ amount: 900 })],
        }),
      },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText('Hunt Pass: 10 days left')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Upgrade to Season' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Add 30 days for $12' })).toBeEnabled()
    expect(screen.getByText('Pause it twice and keep your days')).toBeInTheDocument()
    // The sales cards are gone, and so is the founding price they once paid.
    expect(screen.queryByRole('button', { name: /^Buy/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/last time/)).not.toBeInTheDocument()
    expect(screen.queryByText(/pause/i, { selector: 'button' })).not.toBeInTheDocument()
  })

  it('starts the free days only when asked', async () => {
    const free = billing({ state: 'free', trial_started_at: null, can_start_trial: true })
    const fetchMock = mockFetch({
      'GET /billing': { body: free },
      'POST /billing/trial': {
        body: billing({ trial_ends_at: inDays(7), access_until: inDays(7) }),
      },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText('Free plan')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Start my 7 free days' }))
    expect(await screen.findByText('Free trial: 7 days left')).toBeInTheDocument()
  })

  it('pauses a Season Pass after saying what happens, then resumes it', async () => {
    const season = bought({
      kind: 'pass_90',
      days: 90,
      starts_at: inDays(-20),
      ends_at: inDays(70),
    })
    const running = billing({
      state: 'pass',
      trial_ends_at: inDays(-20),
      access_until: inDays(70),
      pauses_left: 2,
      can_pause: true,
      purchases: [season],
    })
    const fetchMock = mockFetch({
      'GET /billing': { body: running },
      'PATCH /billing/pause': (sent) => ({
        body: (sent as { paused: boolean }).paused
          ? { ...running, state: 'paused', paused_at: inDays(0), pauses_left: 1, can_pause: false }
          : { ...running, pauses_left: 1 },
      }),
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    fireEvent.click(await screen.findByRole('button', { name: 'Pause my pass' }))
    expect(screen.getByText(/keeps your 70 days/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pause and keep my days' }))
    expect(await screen.findByText('Season Pass paused: 70 days kept')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add|Buy|Upgrade/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Resume my pass' }))
    expect(await screen.findByText('Season Pass: 70 days left')).toBeInTheDocument()
    const sent = fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'PATCH')
      .map(([, init]) => JSON.parse(String(init?.body)) as unknown)
    expect(sent).toEqual([{ paused: true }, { paused: false }])
  })

  it('says why a renewing Season Pass can’t be paused', async () => {
    mockFetch({
      'GET /billing': {
        body: billing({ state: 'pass', pauses_left: 2, can_pause: false, renewal: renewal() }),
      },
    })
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })
    expect(await screen.findByText(/cancel automatic renewal first/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pause my pass' })).not.toBeInTheDocument()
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
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ kind: 'pass_90', currency: 'usd' })
  })

  it('shows a buyer in Mexico pesos, and asks for the checkout in pesos', async () => {
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() })
    const answers = mockFetch({
      'GET /billing': { body: billing() },
      'POST /billing/checkout': { body: { url: 'https://sandbox.polar.sh/checkout/x' } },
    })
    const fetchMock = vi.fn((url: string | URL, init?: RequestInit) =>
      String(url).endsWith('/cdn-cgi/trace')
        ? Promise.resolve(new Response('ip=203.0.113.9\nloc=MX\n'))
        : answers(url, init),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<BillingSettings />, { route: '/settings?tab=billing' })

    expect(await screen.findByText(/Prices are in Mexican pesos, tax included/)).toBeVisible()
    expect(screen.getByText('MX$499')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Buy 90 days' }))

    await vi.waitFor(() => {
      const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ kind: 'pass_90', currency: 'mxn' })
    })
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
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ kind: 'pass_90', currency: 'usd' })
  })

  it('is offered with a pass, not on the free plan', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'free', access_until: inDays(-1) }) } })
    open()
    expect(await screen.findByText('Free plan')).toBeInTheDocument()
    expect(screen.queryByText('Automatic renewal')).not.toBeInTheDocument()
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

  it('shows what each renewal costs, not what the first pass cost', async () => {
    mockFetch({
      'GET /billing': { body: billing({ state: 'pass', purchases: [bought({ amount: 900 })] }) },
    })
    open()
    expect(await screen.findByText('$12 each time')).toBeInTheDocument()
    expect(screen.getByText('$29 each time')).toBeInTheDocument()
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

  it('says email stopped, and tracking goes on, once access has ended', async () => {
    mockFetch({ 'GET /billing': { body: billing({ state: 'free', access_until: inDays(-1) }) } })
    renderWithProviders(<AccessBanner />, { route: '/dashboard' })

    expect(await screen.findByRole('status')).toHaveTextContent('keep tracking by hand')
    expect(screen.getByRole('link', { name: 'Buy a pass' })).toHaveAttribute(
      'href',
      '/settings?tab=billing',
    )
  })

  it('stays hidden on the Billing tab itself', async () => {
    const fetchMock = mockFetch({ 'GET /billing': { body: billing({ state: 'free' }) } })
    renderWithProviders(<AccessBanner />, { route: '/settings?tab=billing' })

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
