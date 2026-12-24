import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { useBilling } from '../hooks/useBilling'
import { money, TAX_ADDED_IN } from '../lib/money'
import { upcomingCharge } from '../lib/passes'
import Icon from './Icon'

/** Holds the date of the charge whose notice was closed, so the next charge shows again. */
const KEY = 'jobbear.renewal-notice-closed'

const date = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' })

function readClosed(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/**
 * The week before automatic renewal charges: when, how much, and where to cancel. The same
 * news as the reminder email (services/renewal_reminders.py), for people who miss that.
 *
 * It stays until it's closed instead of fading by itself: it is about money, so it must not
 * vanish while someone is still reading. Hidden on the Billing tab, which says all of this.
 */
export default function RenewalToast() {
  const { data } = useBilling()
  const { pathname, search } = useLocation()
  const [now] = useState(() => Date.now())
  const [closed, setClosed] = useState(readClosed)

  const charge = upcomingCharge(data, now)
  const onBillingTab =
    pathname.startsWith('/settings') && new URLSearchParams(search).get('tab') === 'billing'
  if (!charge || onBillingTab) return null
  // The day, not the exact time: the provider may move the same charge by a few minutes.
  const id = charge.at.toISOString().slice(0, 10)
  if (closed === id) return null

  const close = () => {
    setClosed(id)
    try {
      localStorage.setItem(KEY, id)
    } catch {
      // Storage blocked (private window): it closes, it just comes back on the next visit.
    }
  }

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] z-20 flex view-in items-start gap-3 rounded-panel bg-bark p-4 text-sm text-birch-50 shadow-[0_18px_40px_-16px_rgba(42,31,25,0.7)] sm:left-auto sm:w-96 lg:right-6 lg:bottom-6"
    >
      <Icon name="refresh" size={18} className="mt-0.5 shrink-0 text-honey" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Your pass renews on {date.format(charge.at)}</p>
        <p className="mt-1 leading-relaxed text-birch-300">
          Polar will charge {money(charge.amount, charge.currency)}
          {charge.currency !== 'mxn' && ` (plus tax in ${TAX_ADDED_IN})`}. Cancel before then and
          you pay nothing.
        </p>
        <Link
          to="/settings?tab=billing"
          className="mt-1 inline-block py-2 font-semibold text-honey underline underline-offset-4"
        >
          Manage or cancel
        </Link>
      </div>
      <button
        type="button"
        onClick={close}
        aria-label="Close renewal notice"
        className="-mt-2 -mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-control text-birch-300 hover:bg-birch/10 hover:text-birch-50"
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  )
}
