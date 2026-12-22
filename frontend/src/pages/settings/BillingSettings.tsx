import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { CHECKOUT_WAIT_MS, hasPurchaseSince, useBilling, useCheckout } from '../../hooks/useBilling'
import { errorMessage } from '../../lib/apiErrors'
import { PASSES, daysLeft, passName } from '../../lib/passes'
import type { Billing, PassKind } from '../../types'

const longDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

const formatDate = (iso: string) => longDate.format(new Date(iso))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount / 100)
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`
  }
}

/** One sentence on where access stands, and its date. */
function AccessSummary({ billing }: { billing: Billing }) {
  const left = daysLeft(billing.access_until)
  const lines = {
    unlimited: {
      title: 'No pass needed',
      body: 'Billing is off on this server, so every feature stays on. Nothing to buy.',
      icon: 'check' as const,
      tone: 'bg-pine-50 text-pine-700',
    },
    trial: {
      title: `Free trial: ${plural(left, 'day')} left`,
      body: `Ends ${formatDate(billing.access_until)}. No card needed until then.`,
      icon: 'hourglass' as const,
      tone: 'bg-honey-50 text-bark-700 ring-1 ring-honey/40 ring-inset',
    },
    pass: {
      title: `Pass active: ${plural(left, 'day')} left`,
      body: `Runs until ${formatDate(billing.access_until)}, then stops on its own.`,
      icon: 'check' as const,
      tone: 'bg-pine-50 text-pine-700',
    },
    expired: {
      title: 'Read-only for now',
      body: `Access ended ${formatDate(billing.access_until)}. Everything you tracked is still here to read; a pass lets you add and sync again.`,
      icon: 'lock' as const,
      tone: 'bg-birch-200 text-bark-700',
    },
  }[billing.state]

  return (
    <p className={`flex items-start gap-3 rounded-control px-4 py-3 text-sm ${lines.tone}`}>
      <Icon name={lines.icon} size={18} className="mt-0.5 shrink-0" />
      <span>
        <span className="font-semibold text-bark">{lines.title}.</span> {lines.body}
      </span>
    </p>
  )
}

/** Back from the payment page: wait for the webhook, then say it landed. */
function CheckoutReturn({ billing, since }: { billing: Billing; since: number }) {
  const landed = hasPurchaseSince(billing, since)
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
          <span className="font-semibold text-bark">Taking longer than usual.</span> Your payment is
          safe with Polar; reload this page in a minute, or write to support@jobbear.org with your
          receipt.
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
        {landed ? (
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
  const returned = params.get('checkout') === 'success'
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
  const billing = useBilling({ waitingForPayment: returned, since })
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
    checkout.mutate(kind, { onError: () => setBuying(null) })
  }

  return (
    <div className="max-w-4xl space-y-6">
      <Panel
        title="Your pass"
        icon="key"
        description="One-time payments. Nothing renews and there’s nothing to cancel."
      >
        <div className="space-y-3">
          {returned && <CheckoutReturn billing={data} since={since} />}
          <AccessSummary billing={data} />
        </div>

        {data.can_buy && (
          <>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2">
              {PASSES.map((pass) => (
                <li
                  key={pass.kind}
                  className={`flex flex-col rounded-panel p-5 ${
                    pass.featured
                      ? 'bg-bark text-birch-50'
                      : 'bg-birch-50 text-bark ring-1 ring-birch-300 ring-inset'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-display text-xl font-bold">{pass.name}</h3>
                    {pass.featured && (
                      <span className="rounded-full bg-honey px-2.5 py-0.5 text-xs font-semibold text-bark">
                        Best value
                      </span>
                    )}
                  </div>
                  <p
                    className={`mt-1 text-sm ${pass.featured ? 'text-birch-200' : 'text-bark-500'}`}
                  >
                    {pass.days} days. {pass.blurb}
                  </p>
                  {data.state !== 'expired' && (
                    <p
                      className={`mt-3 text-xs ${pass.featured ? 'text-birch-300' : 'text-bark-500'}`}
                    >
                      Adds {pass.days} days after {shortDate.format(new Date(data.access_until))},
                      so no day is lost.
                    </p>
                  )}
                  <button
                    type="button"
                    className={`mt-5 ${pass.featured ? 'btn-honey' : 'btn-primary'} justify-center`}
                    disabled={buying !== null}
                    aria-busy={buying === pass.kind}
                    onClick={() => buy(pass.kind)}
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
                      `Buy ${pass.days} days`
                    )}
                  </button>
                </li>
              ))}
            </ul>
            {checkout.isError && (
              <p role="alert" className="mt-4 text-sm text-berry">
                {errorMessage(checkout.error, 'Couldn’t open the checkout.')} Nothing was charged;
                try again in a moment.
              </p>
            )}
            <p className="mt-4 text-xs text-bark-500">
              Payment is handled by Polar, our merchant of record. JobBear never sees your card.
            </p>
          </>
        )}
      </Panel>

      {data.purchases.length > 0 && (
        <Panel title="Past passes" icon="list">
          <ul className="divide-y divide-birch-200 text-sm">
            {data.purchases.map((purchase) => (
              <li
                key={purchase.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0"
              >
                <span className="font-semibold">
                  {passName(purchase.kind)}
                  <span className="ml-2 font-normal text-bark-500">
                    {shortDate.format(new Date(purchase.starts_at))} –{' '}
                    {shortDate.format(new Date(purchase.ends_at))}
                  </span>
                </span>
                <span className="text-bark-500 tabular-nums">
                  {purchase.refunded_at ? 'Refunded' : money(purchase.amount, purchase.currency)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  )
}
