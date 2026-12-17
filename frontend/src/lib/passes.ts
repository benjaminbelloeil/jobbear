import type { Billing, PassKind } from '../types'

/** The two hosted passes, named as on the landing page. Prices live at the payment provider. */
export const PASSES: readonly {
  kind: PassKind
  name: string
  days: number
  blurb: string
  featured: boolean
}[] = [
  {
    kind: 'pass_30',
    name: 'Hunt Pass',
    days: 30,
    blurb: 'For a short, focused search.',
    featured: false,
  },
  {
    kind: 'pass_90',
    name: 'Season Pass',
    days: 90,
    blurb: 'Most searches run longer than a month.',
    featured: true,
  },
]

export const passName = (kind: PassKind) => PASSES.find((p) => p.kind === kind)?.name ?? kind

const DAY_MS = 24 * 60 * 60 * 1000

/** Whole days left until `iso`, rounded up: "ends in 1 day" until the very end. */
export function daysLeft(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / DAY_MS))
}

/** The banner shows from this many days before access ends. */
export const ENDING_SOON_DAYS = 3

/** What the access banner should say, if anything. */
export function accessNotice(billing: Billing | undefined, now = Date.now()) {
  if (!billing || billing.state === 'unlimited') return null
  if (billing.state === 'expired') return { tone: 'ended' as const }
  const left = daysLeft(billing.access_until, now)
  return left <= ENDING_SOON_DAYS ? { tone: 'soon' as const, days: left } : null
}
