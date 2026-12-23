import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import Icon from '../../components/Icon'
import AccessTimeline from '../../components/billing/AccessTimeline'
import AutoRenew from '../../components/billing/AutoRenew'
import Panel from '../../components/Panel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { CHECKOUT_WAIT_MS, hasPurchaseSince, useBilling, useCheckout } from '../../hooks/useBilling'
import { useEmailActivity } from '../../hooks/useEmailActivity'
import { errorMessage } from '../../lib/apiErrors'
import { money, TAX_ADDED_IN } from '../../lib/money'
import { PASSES, PASS_PRICES, accessAfter, daysLeft, lastPaid, passName } from '../../lib/passes'
import { plural } from '../../lib/time'
import type { Billing, PassKind, PassPurchase } from '../../types'

const longDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

const formatDate = (iso: string) => longDate.format(new Date(iso))

/** What was paid and not refunded, per currency: "$41.00", or "Nothing yet". */
function totalPaid(paid: PassPurchase[]): string {
  const totals = new Map<string, number>()
  for (const { currency, amount } of paid)
    totals.set(currency, (totals.get(currency) ?? 0) + amount)
  return (
    [...totals].map(([currency, amount]) => money(amount, currency)).join(' + ') || 'Nothing yet'
  )
}

/** The dark band: where access stands, in words and on a timeline. */
function Access({ billing }: { billing: Billing }) {
  const activity = useEmailActivity().data
  const renewing = billing.renewal?.state === 'on'
  const left = daysLeft(billing.access_until)
  const until = formatDate(billing.access_until)
  const paid = billing.purchases.filter((purchase) => purchase.refunded_at === null)
  const lines = {
    unlimited: billing.enabled
      ? {
          title: 'This account never runs out',
          body: 'You run this server, so you don’t need a pass. Everyone else sees their days left here.',
        }
      : {
          title: 'No pass needed',
          body: 'Billing is off on this server, so every feature stays on. Nothing to buy.',
        },
    trial: {
      title: `Free trial: ${plural(left, 'day')} left`,
      body: renewing
        ? `Your first pass starts ${until}.`
        : `Ends ${until}. No card needed until then.`,
    },
    pass: {
      title: `Pass active: ${plural(left, 'day')} left`,
      body: renewing
        ? `Runs until ${until}, then renews automatically.`
        : `Runs until ${until}, then stops on its own. Buy more any time; the days add up.`,
    },
    expired: {
      title: 'Read-only for now',
      body: `Access ended ${until}. Everything you tracked is still here to read; renew to add and sync again.`,
    },
  }[billing.state]

  return (
    <section aria-labelledby="access-title" className="rounded-panel bg-bark text-birch-50">
      <div className="p-6 sm:p-7">
        <h2 id="access-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
          {lines.title}
        </h2>
        <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-birch-300">{lines.body}</p>
        {billing.state !== 'unlimited' && <AccessTimeline billing={billing} />}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-birch/15 px-6 py-5 sm:grid-cols-4 sm:px-7">
        {[
          { label: 'Emails sorted, 30 days', value: activity?.received ?? '–' },
          { label: 'Statuses updated for you', value: activity?.updated ?? '–' },
          { label: 'Passes bought', value: paid.length },
          { label: 'Paid in total', value: totalPaid(paid) },
        ].map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs text-birch-300">{stat.label}</dt>
            <dd className="mt-1 font-semibold tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Back from the payment page: wait for the webhook, then say it landed. */
function CheckoutReturn({
  billing,
  since,
  forRenewal,
}: {
  billing: Billing
  since: number
  /** Back from turning on automatic renewal: with days left, no payment arrives yet. */
  forRenewal: boolean
}) {
  const landed = forRenewal ? billing.renewal?.state === 'on' : hasPurchaseSince(billing, since)
  // useBilling stops polling after CHECKOUT_WAIT_MS; say so instead of spinning forever.
  const [waitedTooLong, setWaitedTooLong] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(
      () => setWaitedTooLong(true),
      Math.max(0, since + CHECKOUT_WAIT_MS - Date.now()),
    )
    return () => window.clearTimeout(timer)
  }, [since])
  if (!landed && waitedTooLong) {
    return (
      <p
        role="status"
        className="flex items-start gap-3 rounded-control bg-birch-200 px-4 py-3 text-sm text-bark-700"
      >
        <Icon name="clock" size={18} className="mt-0.5 shrink-0" />
        <span>
          <span className="font-semibold text-bark">Taking longer than usual.</span> Polar has your
          details; reload this page in a minute, or write to support@jobbear.org with your receipt.
        </span>
      </p>
    )
  }
  return (
    <p
      role="status"
      className={`flex items-start gap-3 rounded-control px-4 py-3 text-sm ${
        landed ? 'bg-pine-50 text-pine-700' : 'bg-birch-200 text-bark-700'
      }`}
    >
      <Icon
        name={landed ? 'check' : 'loader'}
        size={18}
        className={`mt-0.5 shrink-0 ${landed ? '' : 'animate-spin motion-reduce:animate-none'}`}
      />
      <span>
        {forRenewal ? (
          <span className="font-semibold text-bark">
            {landed ? 'Automatic renewal is on.' : 'Turning on automatic renewal…'}
          </span>
        ) : landed ? (
          <>
            <span className="font-semibold text-bark">Pass added.</span> Thanks for backing JobBear.
          </>
        ) : (
          <>
            <span className="font-semibold text-bark">Payment received.</span> Your pass shows up
            here within a few seconds of the payment clearing.
          </>
        )}
      </span>
    </p>
  )
}

export default function BillingSettings() {
  const [params, setParams] = useSearchParams()
  const checkoutParam = params.get('checkout')
  const forRenewal = checkoutParam === 'renewal'
  const returned = checkoutParam === 'success' || forRenewal
  // Polar appends a customer_session_token (a sign-in to its customer portal) to the
  // return URL. We never use it, so drop it before it sits in the browser history.
  useEffect(() => {
    if (!params.has('customer_session_token')) return
    const kept = new URLSearchParams(params)
    kept.delete('customer_session_token')
    setParams(kept, { replace: true })
  }, [params, setParams])
  // When the user came back from paying; purchases from then on count as "this one".
  // A minute of slack covers a webhook that landed before the redirect finished.
  const [since] = useState(() => Date.now() - 60_000)
  const billing = useBilling({
    waitingForPayment: returned && !forRenewal,
    waitingForRenewal: forRenewal,
    since,
  })
  const checkout = useCheckout()
  const [buying, setBuying] = useState<PassKind | null>(null)

  if (billing.isPending) return <SettingsTabSkeleton tab="billing" />
  if (billing.isError) {
    return (
      <Panel className="max-w-4xl" title="Billing" icon="key">
        <p className="text-sm text-bark-700">
          {errorMessage(billing.error, 'Couldn’t load your pass.')} Reload to try again.
        </p>
      </Panel>
    )
  }
  const data = billing.data
  const buy = (kind: PassKind) => {
    setBuying(kind)
    // On success the browser is leaving for the payment page: stay "Opening checkout…"
    // until it does, rather than flicking back to "Buy".
    checkout.mutate(kind, {
      onError: () => setBuying(null),
      // The demo has no payment page to leave for: the pass is added on the spot.
      onSuccess: (url) => {
        if (!url) setBuying(null)
      },
    })
  }

  return (
    <div className="space-y-6">
      {returned && <CheckoutReturn billing={data} since={since} forRenewal={forRenewal} />}
      <Access billing={data} />
      {(data.renewal || (data.can_auto_renew && data.state !== 'unlimited')) && (
        <AutoRenew billing={data} />
      )}
      {data.can_buy ? (
        <Renew
          billing={data}
          buying={buying}
          onBuy={buy}
          error={
            checkout.isError ? errorMessage(checkout.error, 'Couldn’t open the checkout.') : null
          }
        />
      ) : (
        data.enabled &&
        data.state !== 'unlimited' && (
          <Panel title="Renew your pass" icon="refresh">
            <p className="text-sm text-bark-700">
              Passes aren’t on sale right now. Write to support@jobbear.org if yours is about to
              end.
            </p>
          </Panel>
        )
      )}
      <Payments purchases={data.purchases} enabled={data.enabled} />
    </div>
  )
}

/** Both passes, each with the date it would take you to. */
function Renew({
  billing,
  buying,
  onBuy,
  error,
}: {
  billing: Billing
  buying: PassKind | null
  onBuy: (kind: PassKind) => void
  error: string | null
}) {
  const verb = billing.purchases.length > 0 ? 'Renew' : 'Buy'
  return (
    <section aria-labelledby="buy-title" className="panel">
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <h2 id="buy-title" className="text-lg font-bold tracking-tight">
          {verb === 'Renew' ? 'Renew once' : 'Choose a pass'}
        </h2>
        <p className="mt-0.5 max-w-[65ch] text-sm text-bark-500">
          One payment, no strings.{' '}
          {(billing.state === 'trial' || billing.state === 'pass') &&
            'New days start when your current ones end, so buying early loses nothing.'}
        </p>
        {billing.founding_price && (
          <p className="mt-2 max-w-[65ch] text-sm font-medium text-bark">
            The first 50 buyers pay less for their first pass, and there’s still a spot for you.
            Later passes and renewals are full price.
          </p>
        )}
      </div>
      <ul className="mt-5 grid border-t border-birch-200 max-md:divide-y max-md:divide-birch-200 md:grid-cols-2 md:divide-x md:divide-birch-200">
        {PASSES.map((pass) => {
          const last = lastPaid(billing, pass.kind)
          const price = PASS_PRICES[pass.kind]
          return (
            <li key={pass.kind} className="flex flex-col p-5 sm:p-6">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-base font-bold">{pass.name}</h3>
                {pass.featured && (
                  <span className="rounded-full bg-honey px-2.5 py-0.5 text-xs font-semibold">
                    Best value
                  </span>
                )}
              </div>
              <p className="mt-3 font-display text-4xl font-bold tracking-tight">
                {pass.days} days
              </p>
              <p className="mt-2 text-sm text-bark-700">
                {billing.state === 'unlimited'
                  ? pass.blurb
                  : `Takes you to ${shortDate.format(accessAfter(billing, pass.days))}. ${pass.blurb}`}
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
                <button
                  type="button"
                  className={pass.featured ? 'btn-honey' : 'btn-primary'}
                  disabled={buying !== null}
                  aria-busy={buying === pass.kind}
                  onClick={() => onBuy(pass.kind)}
                >
                  {buying === pass.kind ? (
                    <>
                      <Icon
                        name="loader"
                        size={15}
                        className="animate-spin motion-reduce:animate-none"
                      />
                      Opening checkout…
                    </>
                  ) : (
                    `${verb} ${pass.days} days`
                  )}
                </button>
                <span className="text-sm text-bark-500">
                  {billing.founding_price ? (
                    <>
                      <span className="sr-only">
                        {`Founding price ${price.founding}, regular price ${price.listed}`}
                      </span>
                      <span aria-hidden="true">
                        <strong className="text-lg text-bark">{price.founding}</strong>{' '}
                        <s>{price.listed}</s>
                      </span>
                    </>
                  ) : last ? (
                    `You paid ${money(last.amount, last.currency)} last time`
                  ) : (
                    price.listed
                  )}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {error && (
        <p role="alert" className="px-5 pb-4 text-sm font-medium text-berry sm:px-6">
          {error} Nothing was charged; try again in a moment.
        </p>
      )}
      <p className="border-t border-birch-200 px-5 py-4 text-sm text-bark-500 sm:px-6">
        Prices are in US dollars, tax included; in {TAX_ADDED_IN}, tax is added at checkout. Polar
        handles the payment, and JobBear never sees your card.
      </p>
    </section>
  )
}

function purchaseState(purchase: PassPurchase, now: number) {
  if (purchase.refunded_at) return { label: 'Refunded', chip: 'bg-birch-200 text-bark-700' }
  if (new Date(purchase.starts_at).getTime() > now)
    return { label: 'Up next', chip: 'bg-honey-50 text-honey-800 ring-1 ring-honey/40 ring-inset' }
  if (new Date(purchase.ends_at).getTime() > now)
    return { label: 'Active', chip: 'bg-pine-50 text-pine-700' }
  return { label: 'Ended', chip: 'bg-birch-200 text-bark-700' }
}

/** Every payment, with the days it bought and the total. */
function Payments({ purchases, enabled }: { purchases: PassPurchase[]; enabled: boolean }) {
  // One clock for the whole table, read once: a render must not depend on the time it runs.
  const [now] = useState(() => Date.now())
  const paid = purchases.filter((purchase) => purchase.refunded_at === null)

  return (
    <Panel
      title="Payments"
      description={enabled ? 'Every pass you bought and the days it covers.' : undefined}
    >
      {purchases.length === 0 ? (
        <p className="text-sm leading-relaxed text-bark-500">
          {enabled
            ? 'No payments yet. Your passes, their dates and what you paid will be listed here.'
            : 'This server doesn’t take payments.'}
        </p>
      ) : (
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-lg text-sm">
            <thead>
              <tr className="border-b border-birch-200 text-left text-xs text-bark-500">
                <th scope="col" className="px-5 pb-3 font-medium sm:px-6">
                  Pass
                </th>
                <th scope="col" className="pb-3 font-medium">
                  Covers
                </th>
                <th scope="col" className="pb-3 font-medium">
                  Status
                </th>
                <th scope="col" className="px-5 pb-3 text-right font-medium sm:px-6">
                  Paid
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-birch-200">
              {purchases.map((purchase) => {
                const state = purchaseState(purchase, now)
                return (
                  <tr key={purchase.id}>
                    <th scope="row" className="px-5 py-3 text-left font-semibold sm:px-6">
                      {passName(purchase.kind)}
                      <span className="block text-xs font-normal text-bark-500">
                        {purchase.automatic ? 'Renewed' : 'Bought'}{' '}
                        {shortDate.format(new Date(purchase.created_at))}
                      </span>
                    </th>
                    <td className="py-3 pr-4 text-bark-700">
                      {shortDate.formatRange(
                        new Date(purchase.starts_at),
                        new Date(purchase.ends_at),
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${state.chip}`}
                      >
                        {state.label}
                      </span>
                    </td>
                    <td
                      className={`px-5 py-3 text-right tabular-nums sm:px-6 ${
                        purchase.refunded_at ? 'text-bark-500 line-through' : 'font-semibold'
                      }`}
                    >
                      {money(purchase.amount, purchase.currency)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            {paid.length > 0 && (
              <tfoot>
                <tr className="border-t border-birch-300">
                  <th scope="row" colSpan={3} className="px-5 pt-3 text-left font-medium sm:px-6">
                    Total paid
                  </th>
                  <td className="px-5 pt-3 text-right font-semibold tabular-nums sm:px-6">
                    {totalPaid(paid)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {enabled && (
        <p className="mt-5 border-t border-birch-200 pt-4 text-sm text-bark-500">
          Question about a payment? Write to{' '}
          <a
            href="mailto:support@jobbear.org"
            className="font-semibold text-bark underline underline-offset-2"
          >
            support@jobbear.org
          </a>
          .
        </p>
      )}
    </Panel>
  )
}
