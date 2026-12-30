import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import Icon from '../../components/Icon'
import AccessTimeline from '../../components/billing/AccessTimeline'
import AutoRenew from '../../components/billing/AutoRenew'
import MoreDays from '../../components/billing/MoreDays'
import PassOptions from '../../components/billing/PassOptions'
import PauseControl from '../../components/billing/PauseControl'
import StartTrial from '../../components/billing/StartTrial'
import Panel from '../../components/Panel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { CHECKOUT_WAIT_MS, hasPurchaseSince, useBilling } from '../../hooks/useBilling'
import { useEmailActivity } from '../../hooks/useEmailActivity'
import { errorMessage } from '../../lib/apiErrors'
import { money } from '../../lib/money'
import { accessDaysLeft, livePasses, passName } from '../../lib/passes'
import { plural } from '../../lib/time'
import type { Billing, PassPurchase } from '../../types'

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

/** The dark band: your plan, in words and on a timeline, and what you can do with it. */
function Access({ billing }: { billing: Billing }) {
  const activity = useEmailActivity().data
  const renewing = billing.renewal?.state === 'on'
  const left = accessDaysLeft(billing)
  const until = formatDate(billing.access_until)
  const paid = billing.purchases.filter((purchase) => purchase.refunded_at === null)
  const live = livePasses(billing)
  // A Season Pass anywhere in line is the plan you're on: it's the one with more in it.
  const name = passName(
    live.find((pass) => pass.kind === 'pass_90')?.kind ?? live[0]?.kind ?? 'pass_30',
  )
  const [now] = useState(() => Date.now())
  const onTrialDays = new Date(billing.trial_ends_at).getTime() > now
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
    free: billing.can_start_trial
      ? {
          title: 'Free plan',
          body: 'Track applications by hand for as long as you like. To have JobBear read your job email and update them for you, try it free for 7 days. No card, and the days start when you press the button.',
        }
      : {
          title: 'Free plan',
          body: 'Track applications by hand for as long as you like. With a pass, JobBear reads your job email and sends your follow-ups from your own Gmail.',
        },
    trial: {
      title: `Free trial: ${plural(left, 'day')} left`,
      body: renewing
        ? `Your first pass starts ${until}.`
        : `JobBear reads your email and sends your follow-ups until ${until}. After that you’re on the free plan and track by hand.`,
    },
    pass: {
      title: `${name}: ${plural(left, 'day')} left`,
      body: `${onTrialDays ? `Your free days come first, then your pass starts ${formatDate(billing.trial_ends_at)}. ` : ''}${
        renewing
          ? `Runs until ${until}, then renews automatically.`
          : `Runs until ${until}, then ends on its own.`
      }`,
    },
    paused: {
      title: `${name} paused: ${plural(left, 'day')} kept`,
      body: `Paused ${formatDate(billing.paused_at ?? billing.access_until)}. Your days don’t run and JobBear isn’t reading or sending email. You can still track by hand.`,
    },
  }[billing.state]

  return (
    <section aria-labelledby="access-title" className="rounded-panel bg-bark text-birch-50">
      <div className="p-6 sm:p-7">
        <h2 id="access-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
          {lines.title}
        </h2>
        <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-birch-300">{lines.body}</p>
        {billing.can_start_trial && (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <StartTrial onDark />
          </div>
        )}
        {(billing.state === 'pass' || billing.state === 'paused') && (
          <PauseControl billing={billing} />
        )}
        {(billing.state === 'trial' || billing.state === 'pass') && (
          <AccessTimeline billing={billing} />
        )}
      </div>
      {/* All zeros until email was on at least once. */}
      {(billing.state !== 'free' || !billing.can_start_trial) && (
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
      )}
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

  return (
    <div className="space-y-6">
      {returned && <CheckoutReturn billing={data} since={since} forRenewal={forRenewal} />}
      <Access billing={data} />
      {/* With a pass: the way up or more days, then renewal. Without one: the passes. */}
      {data.can_buy ? (
        data.state === 'pass' ? (
          <MoreDays billing={data} />
        ) : (
          // Paused: the next step is to resume, not to buy.
          data.state !== 'paused' && <PassOptions billing={data} />
        )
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
      {(data.renewal || (data.can_auto_renew && data.state === 'pass')) && (
        <AutoRenew billing={data} />
      )}
      <Payments purchases={data.purchases} enabled={data.enabled} />
    </div>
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
