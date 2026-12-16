import { useState } from 'react'

import { useApplyEmail, useDismissEmail } from '../../hooks/useMutations'
import { errorMessage, hasStatus } from '../../lib/apiErrors'
import { isTransitionAllowed, statusForClassification } from '../../lib/statusRules'
import {
  APPLICATION_STATUSES,
  type Application,
  type ApplicationStatus,
  type Email,
} from '../../types'
import Select from '../form/Select'
import Icon from '../Icon'
import { STATUS_META } from '../statusStyles'

/** "Only link it": apply without changing the status. */
const LINK_ONLY = ''

/**
 * The decision for one email in the review queue: which application it belongs to, whether
 * it changes the status, then Apply or Dismiss. Both remove the card at once; the queue,
 * the applications and the stats refetch behind it.
 */
export default function ReviewActions({
  email,
  applications,
}: {
  email: Email
  /** Applications to pick from (most recently active first). */
  applications: Application[]
}) {
  const apply = useApplyEmail()
  const dismiss = useDismissEmail()
  const busy = apply.isPending || dismiss.isPending

  const [applicationId, setApplicationId] = useState(
    email.application_id ? String(email.application_id) : '',
  )
  const target = applications.find((app) => String(app.id) === applicationId)
  // Suggest the status the email implies, if that move is allowed from where the
  // application is now. The user can change it or choose "only link".
  const suggested = statusForClassification(email.classification)
  const [toStatus, setToStatus] = useState<string | null>(null)
  const status =
    toStatus ??
    (suggested && target && isTransitionAllowed(target.status, suggested) ? suggested : LINK_ONLY)
  const [missing, setMissing] = useState(false)

  const onApply = () => {
    if (busy) return
    if (!applicationId) return setMissing(true)
    apply.mutate({
      emailId: email.id,
      body: {
        application_id: Number(applicationId),
        to_status: status === LINK_ONLY ? null : (status as ApplicationStatus),
      },
    })
  }
  const onDismiss = () => {
    if (!busy) dismiss.mutate(email.id)
  }

  const failure = apply.error ?? dismiss.error
  // 409: someone (another tab, the sync) already handled it. Not worth an error.
  const message = failure
    ? hasStatus(failure, 409)
      ? 'This email was already handled. Refreshing the inbox…'
      : errorMessage(failure, 'That didn’t work. Try again.')
    : ''

  const statusOptions = [
    { value: LINK_ONLY, label: 'Only link it' },
    ...APPLICATION_STATUSES.filter((s) => !target || isTransitionAllowed(target.status, s)).map(
      (s) => ({ value: s, label: `Move to ${STATUS_META[s].label}`, dot: STATUS_META[s].hex }),
    ),
  ]

  return (
    <div className="w-full space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Application"
          icon="briefcase"
          placeholder="Which application?"
          emptyText="No applications yet."
          value={applicationId}
          onChange={(value) => {
            setApplicationId(value)
            setToStatus(null)
            setMissing(false)
            apply.reset()
          }}
          options={applications.map((app) => ({
            value: String(app.id),
            label: `${app.company?.name ?? 'Unknown company'}: ${app.position}`,
            hint: STATUS_META[app.status].label,
          }))}
          error={missing ? 'Pick the application this email is about.' : undefined}
        />
        <Select
          label="Status"
          value={status}
          onChange={(value) => {
            setToStatus(value)
            apply.reset()
          }}
          options={statusOptions}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onApply}
          aria-disabled={busy || undefined}
          aria-busy={apply.isPending || undefined}
          className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          <Icon name="check" size={16} />
          {apply.isPending ? 'Applying…' : 'Apply to application'}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-disabled={busy || undefined}
          aria-busy={dismiss.isPending || undefined}
          className="btn-ghost aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          {dismiss.isPending ? 'Dismissing…' : 'Dismiss'}
        </button>
      </div>
      <p role="alert" className="text-sm font-medium text-berry empty:hidden">
        {message}
      </p>
    </div>
  )
}
