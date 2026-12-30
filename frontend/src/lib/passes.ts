import type { Currency } from './currency'
import type { Billing, PassKind, PassPurchase } from '../types'

/**
 * What each pass costs. Polar holds the real prices and the founding discounts
 * (docs/deploying.md, section 10), so change both together.
 */
export const PASS_PRICES: Record<
  Currency,
  Record<PassKind, { listed: string; founding: string }>
> = {
  usd: {
    pass_30: { listed: '$12', founding: '$9' },
    pass_90: { listed: '$29', founding: '$19' },
  },
  // Not a conversion that moves with the exchange rate: prices of their own, tax included.
  mxn: {
    pass_30: { listed: 'MX$199', founding: 'MX$149' },
    pass_90: { listed: 'MX$499', founding: 'MX$329' },
  },
}

/** What the Season Pass has over the Hunt Pass. The rules are in services/billing.py. */
export const SEASON_PERKS: readonly string[] = [
  'Everything in the Hunt Pass',
  'Pause it twice and keep your days',
  'Costs less than three Hunt Passes',
]

/** The two hosted passes, named as on the landing page. */
export const PASSES: readonly {
  kind: PassKind
  name: string
  days: number
  blurb: string
  perks: readonly string[]
  featured: boolean
}[] = [
  {
    kind: 'pass_30',
    name: 'Hunt Pass',
    days: 30,
    blurb: 'For a short, focused search.',
    perks: [
      'JobBear reads your job email',
      'Updates and adds applications for you',
      'Send follow-ups from your own Gmail, without leaving JobBear',
    ],
    featured: false,
  },
  {
    kind: 'pass_90',
    name: 'Season Pass',
    days: 90,
    blurb: 'Most searches run longer than a month.',
    perks: SEASON_PERKS,
    featured: true,
  },
]

export const passName = (kind: PassKind) => PASSES.find((p) => p.kind === kind)?.name ?? kind

export const passDays = (kind: PassKind) => PASSES.find((p) => p.kind === kind)?.days ?? 0

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days left until `iso`, rounded up: "ends in 1 day" until the very end. */
export function daysLeft(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / DAY_MS))
}

/** The clock access is measured against: it stands still while a pass is paused. */
const accessClock = (billing: Billing, now: number) =>
  billing.paused_at ? new Date(billing.paused_at).getTime() : now

/** Whole days of access left, or kept while paused. */
export const accessDaysLeft = (billing: Billing, now = Date.now()) =>
  daysLeft(billing.access_until, accessClock(billing, now))

/** Paid passes with days left, the one in use (or next in line) first. */
export function livePasses(billing: Billing, now = Date.now()): PassPurchase[] {
  if (billing.state !== 'pass' && billing.state !== 'paused') return []
  const clock = accessClock(billing, now)
  return billing.purchases
    .filter((p) => p.refunded_at === null && new Date(p.ends_at).getTime() > clock)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
}

/**
 * Is JobBear not reading this account's email, nor sending from its Gmail? Unknown (still
 * loading) counts as no: the API refuses anyway.
 */
export const emailIsOff = (billing: Billing | undefined) =>
  billing?.state === 'free' || billing?.state === 'paused'

/** When access would end after buying `days` more: they go on top of what's left. */
export function accessAfter(billing: Billing, days: number, now = Date.now()): Date {
  return new Date(Math.max(now, new Date(billing.access_until).getTime()) + days * DAY_MS)
}

/**
 * When automatic renewal would first charge: after the whole days left, as in
 * services/billing.py. null = today, because less than a day is left.
 */
export function firstChargeDate(billing: Billing, now = Date.now()): Date | null {
  const days = Math.floor((new Date(billing.access_until).getTime() - now) / DAY_MS)
  return days > 0 ? new Date(now + days * DAY_MS) : null
}

/** The free days of email each account can start once (services/billing.py TRIAL_DAYS). */
export const TRIAL_DAYS = 7

export interface AccessSpan {
  id: string
  label: string
  kind: 'trial' | 'pass'
  start: number
  end: number
}

/**
 * The stretches of access an account has had, oldest first: the trial, then each pass.
 * Refunded passes are left out, and nothing runs past `access_until`: a refund moves that
 * date back but keeps the dates written on later passes.
 */
export function accessSpans(billing: Billing): AccessSpan[] {
  const limit = new Date(billing.access_until).getTime()
  const spans: AccessSpan[] = [
    ...(billing.trial_started_at
      ? [
          {
            id: 'trial',
            label: 'Free trial',
            kind: 'trial' as const,
            start: new Date(billing.trial_started_at).getTime(),
            end: new Date(billing.trial_ends_at).getTime(),
          },
        ]
      : []),
    ...billing.purchases
      .filter((purchase) => !purchase.refunded_at)
      .map((purchase) => ({
        id: `pass-${purchase.id}`,
        label: passName(purchase.kind),
        kind: 'pass' as const,
        start: new Date(purchase.starts_at).getTime(),
        end: Math.min(limit, new Date(purchase.ends_at).getTime()),
      })),
  ]
  return spans.filter((span) => span.end > span.start).sort((a, b) => a.start - b.start)
}

/** How long before an automatic charge people are told (services/renewal_reminders.py). */
export const REMIND_DAYS = 7

/** The automatic charge coming within a week, if there is one. */
export function upcomingCharge(billing: Billing | undefined, now = Date.now()) {
  const renewal = billing?.renewal
  if (renewal?.state !== 'on' || !renewal.next_charge_at) return null
  const at = new Date(renewal.next_charge_at)
  const left = at.getTime() - now
  if (left <= 0 || left > REMIND_DAYS * DAY_MS) return null
  return { at, amount: renewal.amount, currency: renewal.currency }
}

/** The banner shows from this many days before access ends. */
export const ENDING_SOON_DAYS = 3

/** After access ends, the banner says so for this long. Then the free plan is just normal. */
export const ENDED_NOTICE_DAYS = 7

/** What the access banner should say, if anything. */
export function accessNotice(billing: Billing | undefined, now = Date.now()) {
  if (!billing || billing.state === 'unlimited' || billing.state === 'paused') return null
  if (billing.state === 'free') {
    const hadAccess = billing.trial_started_at !== null || billing.pass_ends_at !== null
    const since = now - new Date(billing.access_until).getTime()
    return hadAccess && since < ENDED_NOTICE_DAYS * DAY_MS ? { tone: 'ended' as const } : null
  }
  // Automatic renewal is on: nothing is ending, so there is nothing to warn about.
  if (billing.renewal?.state === 'on') return null
  const left = daysLeft(billing.access_until, now)
  return left <= ENDING_SOON_DAYS ? { tone: 'soon' as const, days: left } : null
}
