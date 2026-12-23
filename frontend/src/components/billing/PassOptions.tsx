import { useState } from 'react'

import { useCheckout } from '../../hooks/useBilling'
import { errorMessage } from '../../lib/apiErrors'
import { money, TAX_ADDED_IN } from '../../lib/money'
import { PASSES, PASS_PRICES, accessAfter, lastPaid } from '../../lib/passes'
import type { Billing, PassKind } from '../../types'
import Icon from '../Icon'

const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

/**
 * Both passes, each with its price and the date it would take you to. Shown in Settings →
 * Billing, and on the profile while there is no pass. Paying always returns to Billing.
 */
export default function PassOptions({ billing }: { billing: Billing }) {
  const checkout = useCheckout()
  const [buying, setBuying] = useState<PassKind | null>(null)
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
      {checkout.isError && (
        <p role="alert" className="px-5 pb-4 text-sm font-medium text-berry sm:px-6">
          {errorMessage(checkout.error, 'Couldn’t open the checkout.')} Nothing was charged; try
          again in a moment.
        </p>
      )}
      <p className="border-t border-birch-200 px-5 py-4 text-sm text-bark-500 sm:px-6">
        Prices are in US dollars, tax included; in {TAX_ADDED_IN}, tax is added at checkout. Polar
        handles the payment, and JobBear never sees your card.
      </p>
    </section>
  )
}
