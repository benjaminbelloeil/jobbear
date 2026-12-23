import { useState } from 'react'

import { useBillingPortal, useSetAutoRenew, useStartAutoRenew } from '../../hooks/useBilling'
import { errorMessage } from '../../lib/apiErrors'
import { money, TAX_ADDED_IN } from '../../lib/money'
import { PASSES, firstChargeDate, lastPaid, passDays } from '../../lib/passes'
import { isDemo } from '../../mode'
import type { Billing, PassKind, Renewal } from '../../types'
import Icon, { type IconName } from '../Icon'

const date = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' })

/**
 * Automatic renewal: off until you turn it on here, and cancelled in one click.
 * It is never offered inside a purchase, so nobody turns it on by accident.
 */
export default function AutoRenew({ billing }: { billing: Billing }) {
  const { renewal } = billing
  const state: { word: string; chip: string; icon: IconName } = !renewal
    ? { word: 'Off', chip: 'bg-birch-200 text-bark-700', icon: 'refresh' }
    : {
        on: { word: 'On', chip: 'bg-pine-50 text-pine-700', icon: 'refresh' as const },
        canceled: { word: 'Cancelled', chip: 'bg-birch-200 text-bark-700', icon: 'x' as const },
        payment_failed: {
          word: 'Payment failed',
          chip: 'bg-berry-50 text-berry',
          icon: 'alert' as const,
        },
      }[renewal.state]

  return (
    <section aria-labelledby="renewal-title" className="panel p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="renewal-title" className="text-lg font-bold tracking-tight">
          Automatic renewal
        </h2>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${state.chip}`}
        >
          <Icon name={state.icon} size={12} />
          {state.word}
        </span>
      </div>
      {renewal ? <Manage billing={billing} renewal={renewal} /> : <TurnOn billing={billing} />}
    </section>
  )
}

function Spinner() {
  return <Icon name="loader" size={15} className="animate-spin motion-reduce:animate-none" />
}

/** Off: pick how many days, and see when the first charge would be. */
function TurnOn({ billing }: { billing: Billing }) {
  const [now] = useState(() => Date.now())
  const [kind, setKind] = useState<PassKind>(billing.purchases[0]?.kind ?? 'pass_30')
  const start = useStartAutoRenew()
  const first = firstChargeDate(billing, now)
  // On success the browser is leaving for the payment page, so stay busy until it does.
  const busy = start.isPending || Boolean(start.data)

  return (
    <div className="mt-2 grid items-end gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <p className="max-w-[65ch] text-sm leading-relaxed text-pretty text-bark-700">
          Your access ends on its own unless you turn this on.{' '}
          {first
            ? `Turn it on and nothing is charged until ${date.format(first)}, when your current days run out.`
            : 'Your days have run out, so turning it on charges the first pass today.'}{' '}
          We email you a week before each charge, and you can cancel any time.
        </p>
        {billing.founding_price && (
          <p className="mt-2 max-w-[65ch] text-sm font-medium text-bark">
            Renewals are full price. To get the founding price, buy your first pass below before
            turning this on.
          </p>
        )}
        <fieldset className="mt-4">
          <legend className="sr-only">Renew every</legend>
          <div className="flex flex-wrap gap-3">
            {PASSES.map((pass) => {
              const last = lastPaid(billing, pass.kind)
              return (
                <label key={pass.kind} className="choice min-w-52 max-sm:w-full">
                  <input
                    type="radio"
                    name="renew-every"
                    className="radio"
                    checked={kind === pass.kind}
                    onChange={() => setKind(pass.kind)}
                  />
                  <span className="text-sm">
                    <span className="block font-semibold">Every {pass.days} days</span>
                    <span className="block text-bark-500">
                      {last ? `${money(last.amount, last.currency)} last time` : pass.name}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        </fieldset>
      </div>
      <div className="lg:text-right">
        <button
          type="button"
          className="btn-primary max-sm:w-full"
          aria-disabled={busy}
          onClick={() => {
            if (!busy) start.mutate(kind)
          }}
        >
          {busy ? <Spinner /> : <Icon name="refresh" size={15} />}
          {busy ? 'Opening Polar…' : 'Turn on automatic renewal'}
        </button>
        <p className="mt-2 text-xs text-bark-500">You see the price before you confirm.</p>
      </div>
      {start.isError && (
        <p role="alert" className="text-sm font-medium text-berry lg:col-span-2">
          {errorMessage(start.error, 'Couldn’t open Polar.')} Automatic renewal is still off.
        </p>
      )}
    </div>
  )
}

/** On, cancelled or failing: what happens next, and the way to change it. */
function Manage({ billing, renewal }: { billing: Billing; renewal: Renewal }) {
  const update = useSetAutoRenew()
  const portal = useBillingPortal()
  const price = money(renewal.amount, renewal.currency)
  const next = renewal.next_charge_at ? date.format(new Date(renewal.next_charge_at)) : null
  const until = date.format(new Date(billing.access_until))
  const failed = renewal.state === 'payment_failed'
  const canceled = renewal.state === 'canceled'
  const opening = portal.isPending || Boolean(portal.data)

  return (
    <div className="mt-2 grid items-end gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <p className="max-w-[60ch] text-sm leading-relaxed text-bark-700">
          {failed
            ? 'Your last charge didn’t go through. Polar keeps retrying for a few weeks. Update your card, or cancel to stop it now.'
            : canceled
              ? `You won’t be charged again. The days you paid for stay yours until ${until}.`
              : 'Polar charges your card and the new days are added after your current ones. We email you a week before.'}
        </p>
        {!canceled && (
          <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3 text-sm">
            {!failed && next && (
              <div>
                <dt className="text-bark-500">Next charge</dt>
                <dd className="mt-0.5 font-semibold">{next}</dd>
              </div>
            )}
            <div>
              <dt className="text-bark-500">Amount</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{price}</dd>
              <dd className="mt-0.5 text-bark-500">Plus tax in {TAX_ADDED_IN}</dd>
            </div>
            <div>
              <dt className="text-bark-500">Adds</dt>
              <dd className="mt-0.5 font-semibold">{passDays(renewal.kind)} days</dd>
            </div>
          </dl>
        )}
      </div>
      <div className="flex flex-wrap gap-2 lg:justify-end">
        {!isDemo() && !canceled && (
          <button
            type="button"
            className={failed ? 'btn-honey' : 'btn-soft'}
            aria-disabled={opening}
            onClick={() => {
              if (!opening) portal.mutate()
            }}
          >
            {opening ? <Spinner /> : <Icon name="external" size={15} />}
            Change card
          </button>
        )}
        <button
          type="button"
          className={canceled ? 'btn-primary' : 'btn-soft'}
          aria-disabled={update.isPending}
          onClick={() => {
            if (!update.isPending) update.mutate(canceled)
          }}
        >
          {update.isPending && <Spinner />}
          {canceled ? 'Turn back on' : 'Cancel automatic renewal'}
        </button>
      </div>
      {(update.isError || portal.isError) && (
        <p role="alert" className="text-sm font-medium text-berry lg:col-span-2">
          {update.isError
            ? `${errorMessage(update.error, 'Couldn’t reach Polar.')} Nothing changed; try again in a moment.`
            : errorMessage(portal.error, 'Couldn’t open Polar. Try again in a moment.')}
        </p>
      )}
    </div>
  )
}
