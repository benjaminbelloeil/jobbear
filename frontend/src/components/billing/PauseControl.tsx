import { useState } from 'react'

import { useSetPause } from '../../hooks/useBilling'
import { errorMessage } from '../../lib/apiErrors'
import { accessDaysLeft } from '../../lib/passes'
import { plural } from '../../lib/time'
import type { Billing } from '../../types'
import Icon from '../Icon'

/** Pause a Season Pass and keep its days, or resume it. Sits on the dark plan band. */
export default function PauseControl({ billing }: { billing: Billing }) {
  const pause = useSetPause()
  const [asking, setAsking] = useState(false)
  const paused = billing.state === 'paused'
  const failed = pause.isError && (
    <p role="alert" className="w-full text-sm font-medium text-birch-50">
      {errorMessage(pause.error, 'That didn’t save.')} Nothing changed.
    </p>
  )

  if (paused)
    return (
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-honey"
          aria-disabled={pause.isPending}
          onClick={() => {
            if (!pause.isPending) pause.mutate(false)
          }}
        >
          {pause.isPending ? 'Resuming…' : 'Resume my pass'}
        </button>
        {failed}
      </div>
    )

  if (billing.pauses_left === 0) return null
  if (!billing.can_pause)
    return (
      <p className="mt-5 text-sm text-birch-300">
        {billing.renewal?.state === 'on'
          ? 'To pause, cancel automatic renewal first.'
          : 'You can pause once your Season Pass is running.'}
      </p>
    )

  if (!asking)
    return (
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="btn-outline-light" onClick={() => setAsking(true)}>
          <Icon name="hourglass" size={15} />
          Pause my pass
        </button>
        <span className="text-sm text-birch-300">
          Taking a break? You can pause {billing.pauses_left === 1 ? 'once' : 'twice'}
          {billing.pauses_left === 1 ? ' more' : ''}.
        </span>
      </div>
    )
  return (
    <div role="group" aria-label="Pause your pass" className="mt-5 flex flex-wrap gap-2">
      <p className="w-full max-w-[65ch] text-sm text-birch-300">
        JobBear stops reading your email and keeps your {plural(accessDaysLeft(billing), 'day')}{' '}
        until you resume. Email that arrives meanwhile is sorted then. This uses 1 of your{' '}
        {plural(billing.pauses_left, 'pause')}.
      </p>
      <button
        type="button"
        className="btn-honey"
        aria-disabled={pause.isPending}
        onClick={() => {
          if (!pause.isPending) pause.mutate(true, { onSuccess: () => setAsking(false) })
        }}
      >
        {pause.isPending ? 'Pausing…' : 'Pause and keep my days'}
      </button>
      <button type="button" className="btn-outline-light" onClick={() => setAsking(false)}>
        Not now
      </button>
      {failed}
    </div>
  )
}
