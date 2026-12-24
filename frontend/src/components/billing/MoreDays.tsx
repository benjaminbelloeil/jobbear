import { useBuyPass } from '../../hooks/useBilling'
import { useCurrency } from '../../hooks/useCurrency'
import { PRICE_NOTE } from '../../lib/currency'
import { PASS_PRICES, SEASON_PERKS, accessAfter, livePasses } from '../../lib/passes'
import type { Billing, PassKind } from '../../types'
import Icon from '../Icon'

const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

/**
 * For someone who already has a pass: the one step up (Hunt to Season), then plain "add
 * days" buttons. Not the two sales cards again; they already bought.
 */
export default function MoreDays({ billing }: { billing: Billing }) {
  const { buy, buying, error } = useBuyPass()
  const hasSeason = livePasses(billing).some((pass) => pass.kind === 'pass_90')
  const currency = useCurrency()
  const prices = PASS_PRICES[currency]
  const season = prices.pass_90
  const until = shortDate.format(accessAfter(billing, 90))

  const add = (kind: PassKind, days: number) => (
    <button
      type="button"
      className="btn-soft"
      aria-disabled={buying !== null}
      aria-busy={buying === kind}
      onClick={() => buy(kind)}
    >
      {buying === kind ? 'Opening checkout…' : `Add ${days} days for ${prices[kind].listed}`}
    </button>
  )

  return (
    <section aria-labelledby="more-title" className="panel">
      {!hasSeason && (
        <div className="grid gap-x-10 gap-y-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div>
            <h2 id="more-title" className="text-lg font-bold tracking-tight">
              Upgrade to the Season Pass
            </h2>
            <p className="mt-0.5 max-w-[60ch] text-sm text-bark-500">
              90 more days on top of the ones you have, which takes you to {until}.
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {SEASON_PERKS.map((perk) => (
                <li key={perk} className="flex items-start gap-2">
                  <Icon name="check" size={16} className="mt-0.5 shrink-0 text-pine" />
                  {perk}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 md:flex-col md:items-end">
            <p>
              <span className="font-display text-4xl font-bold tracking-tight">
                {season.listed}
              </span>
              <span className="ml-2 text-sm text-bark-500">one payment</span>
            </p>
            <button
              type="button"
              className="btn-honey"
              aria-disabled={buying !== null}
              aria-busy={buying === 'pass_90'}
              onClick={() => buy('pass_90')}
            >
              {buying === 'pass_90' ? 'Opening checkout…' : 'Upgrade to Season'}
            </button>
          </div>
        </div>
      )}
      <div
        className={`flex flex-wrap items-center gap-x-6 gap-y-3 p-5 sm:px-6 ${hasSeason ? '' : 'border-t border-birch-200'}`}
      >
        <div className="min-w-0 flex-1 basis-64">
          {hasSeason ? (
            <h2 id="more-title" className="text-lg font-bold tracking-tight">
              Add more days
            </h2>
          ) : (
            <p className="font-semibold">Only need a little longer?</p>
          )}
          <p className="mt-0.5 text-sm text-bark-500">
            New days go after the ones you have, so buying early loses nothing.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {add('pass_30', 30)}
          {hasSeason && add('pass_90', 90)}
        </div>
      </div>
      {error && (
        <p role="alert" className="px-5 pb-4 text-sm font-medium text-berry sm:px-6">
          {error}
        </p>
      )}
      <p className="border-t border-birch-200 px-5 py-4 text-sm text-bark-500 sm:px-6">
        {PRICE_NOTE[currency]}
      </p>
    </section>
  )
}
