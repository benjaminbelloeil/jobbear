import { useBuyPass } from '../../hooks/useBilling'
import { useCurrency } from '../../hooks/useCurrency'
import { PRICE_NOTE } from '../../lib/currency'
import { PASSES, PASS_PRICES, accessAfter } from '../../lib/passes'
import type { Billing } from '../../types'
import Icon from '../Icon'

const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

/**
 * Both passes, for someone without one: what each adds, its price and the date it would take
 * you to. Shown in Settings → Billing and on the profile. With a pass, Billing shows
 * MoreDays instead. Paying always returns to Billing.
 */
export default function PassOptions({ billing }: { billing: Billing }) {
  const { buy, buying, error } = useBuyPass()
  const currency = useCurrency()
  return (
    <section aria-labelledby="buy-title" className="panel">
      <div className="p-5 pb-0 sm:p-6 sm:pb-0">
        <h2 id="buy-title" className="text-lg font-bold tracking-tight">
          Let JobBear read your email and send your follow-ups
        </h2>
        <p className="mt-0.5 max-w-[65ch] text-sm text-bark-500">
          Tracking by hand stays free. A pass is one payment, and it ends on its own.{' '}
          {billing.state === 'trial' &&
            'Its days start when your free ones end, so buying early loses nothing.'}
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
          const price = PASS_PRICES[currency][pass.kind]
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
              <ul className="mt-4 mb-5 space-y-2 text-sm">
                {pass.perks.map((perk) => (
                  <li key={perk} className="flex items-start gap-2">
                    <Icon name="check" size={16} className="mt-0.5 shrink-0 text-pine" />
                    {perk}
                  </li>
                ))}
              </ul>
              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-3">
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
                    `Buy ${pass.days} days`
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
          {error}
        </p>
      )}
      <p className="border-t border-birch-200 px-5 py-4 text-sm text-bark-500 sm:px-6">
        {PRICE_NOTE[currency]} Polar handles the payment, and JobBear never sees your card.
      </p>
    </section>
  )
}
