import { Link } from 'react-router-dom'

import type { Billing } from '../../types'
import Icon from '../Icon'
import StartTrial from './StartTrial'

/**
 * Shown where email would be (Inbox, Settings → Email, setup) while JobBear isn't reading it:
 * what a pass adds, and the one next step. Render it only when `emailIsOff(billing)`.
 */
export default function EmailOff({
  billing,
  boxed = true,
}: {
  billing: Billing
  /** false inside a panel that already frames it. */
  boxed?: boolean
}) {
  const paused = billing.state === 'paused'
  return (
    <section
      aria-label="Email reading is off"
      className={`flex w-full flex-wrap items-center gap-x-6 gap-y-4 ${
        boxed ? 'rounded-panel bg-honey-50 p-5 ring-1 ring-honey/40 ring-inset sm:p-6' : ''
      }`}
    >
      <Icon name={paused ? 'hourglass' : 'mail'} size={22} className="shrink-0 text-honey-800" />
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-semibold">
          {paused ? 'Your pass is paused' : 'Let JobBear read your job email'}
        </p>
        <p className="mt-0.5 max-w-[60ch] text-sm leading-relaxed text-bark-700">
          {paused
            ? 'Email that arrives now is kept, and sorted when you resume. You can still track by hand.'
            : billing.can_start_trial
              ? 'It updates your applications from the replies you get. Try it free for 7 days, no card. The days start when you press the button.'
              : 'It updates your applications from the replies you get. That needs a pass; tracking by hand stays free.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {billing.can_start_trial && <StartTrial />}
        <Link
          to="/settings?tab=billing"
          className={billing.can_start_trial ? 'btn-ghost' : 'btn-honey'}
        >
          {paused ? 'Resume it in Billing' : 'See passes'}
        </Link>
      </div>
    </section>
  )
}
