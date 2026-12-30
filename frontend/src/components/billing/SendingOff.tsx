import { Link } from 'react-router-dom'

import type { Billing } from '../../types'
import StartTrial from './StartTrial'

/**
 * Shown where the send button would be, while the account has no trial or pass: what it adds and
 * the one next step. Render it only when `emailIsOff(billing)`.
 */
export default function SendingOff({ billing }: { billing: Billing }) {
  const paused = billing.state === 'paused'
  return (
    <div>
      <p className="max-w-[60ch] text-sm leading-relaxed text-bark-700">
        {paused
          ? 'Sending from JobBear is off while your pass is paused.'
          : billing.can_start_trial
            ? 'Send from your own Gmail without leaving JobBear. It’s part of a pass, and free for 7 days, no card.'
            : 'Send from your own Gmail without leaving JobBear. It’s part of a pass.'}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {billing.can_start_trial && <StartTrial />}
        <Link
          to="/settings?tab=billing"
          className={billing.can_start_trial ? 'btn-ghost' : 'btn-honey'}
        >
          {paused ? 'Resume it in Billing' : 'See passes'}
        </Link>
      </div>
    </div>
  )
}
