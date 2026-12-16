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
  applicationsFailed = false,
  onDone,
}: {
  email: Email
  /** Applications to pick from (most recently active first). */
  applications: Application[]
  /** The applications list didn't load: say so under the picker. */
  applicationsFailed?: boolean
  /** Called after the email leaves the queue, so the page can move focus somewhere useful. */
  onDone?: () => void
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

  const pickerId = `review-app-${email.id}`
  const onApply = () => {
    if (busy) return
    // Each action starts clean, so an old error from the other button never hides this one.
    apply.reset()
    dismiss.reset()
    if (!applicationId) {
      setMissing(true)
      document.getElementById(pickerId)?.focus()
      return
    }
    apply.mutate(
      {
        emailId: email.id,
        body: {
          application_id: Number(applicationId),
          to_status: status === LINK_ONLY ? null : (status as ApplicationStatus),
        },
      },
      { onSuccess: onDone },
    )
  }
  const onDismiss = () => {
    if (busy) return
    apply.reset()
    dismiss.reset()
    dismiss.mutate(email.id, { onSuccess: onDone })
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
    // Laid out by the card's width (a container), not the window's: the card shares its row
    // with the classifier box, so it is narrower than the screen suggests.
    <div className="@container w-full space-y-3">
      <div className="grid gap-3 @lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Select
          id={pickerId}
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
          options={[
            ...applications.map((app) => ({
              value: String(app.id),
              label: `${app.company?.name ?? 'Unknown company'}: ${app.position}`,
              hint: STATUS_META[app.status].label,
            })),
            // The matched application may be older than the 100 loaded: keep it pickable.
            ...(email.application_id && !applications.some((a) => a.id === email.application_id)
              ? [
                  {
                    value: String(email.application_id),
                    label: `Application #${email.application_id}`,
                  },
                ]
              : []),
          ]}
          hint={
            applicationsFailed ? 'Your applications didn’t load; refresh to pick one.' : undefined
          }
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
