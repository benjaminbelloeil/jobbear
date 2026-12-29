import { type ReactNode, useState } from 'react'

import { useApplyEmail, useDismissEmail } from '../../hooks/useMutations'
import { isUnsorted } from '../../hooks/useReviewQueue'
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
import AddFromEmail from './AddFromEmail'

/** "Only link it": apply without changing the status. */
const LINK_ONLY = ''

/** The application JobBear matched, or the one it seems to be about under another name. */
const likelyApplication = (email: Email) =>
  email.application_id ?? email.suggested_application_id ?? null

const nameKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
/** "Stripe" and "Stripe, Inc." are one company: one name starts with the other. */
const sameName = (a: string, b: string) =>
  nameKey(a).startsWith(nameKey(b)) || nameKey(b).startsWith(nameKey(a))

interface ReviewProps {
  email: Email
  /** Applications to pick from (most recently active first). */
  applications: Application[]
  /** The applications list didn't load: say so under the picker. */
  applicationsFailed?: boolean
  /** Called after the email leaves the queue, so the page can move focus somewhere useful. */
  onDone?: () => void
}

/**
 * The decision for one email in the review queue. An email nothing matched is most likely
 * about an application JobBear doesn't know yet, so it offers to add it, filled in; linking it
 * to an existing one is the other choice. Every way out removes the card at once; the queue,
 * the applications and the stats refetch behind it.
 */
export default function ReviewActions(props: ReviewProps) {
  const { email, applications, applicationsFailed, onDone } = props
  const [choice, setChoice] = useState<'add' | 'link' | null>(null)
  const dismiss = useDismissEmail()

  // The AI reads new email within seconds: asking the user first would be asking too early.
  const waiting = isUnsorted(email) && choice === null
  const mode = choice ?? (likelyApplication(email) === null ? 'add' : 'link')
  const canLink = applications.length > 0 || applicationsFailed

  if (mode === 'link' && !waiting)
    return (
      <LinkToApplication {...props}>
        <button type="button" className="btn-ghost" onClick={() => setChoice('add')}>
          Add a new application instead
        </button>
      </LinkToApplication>
    )

  return (
    // Laid out by the card's width (a container), not the window's: the card shares its row
    // with the classifier box, so it is narrower than the screen suggests.
    <div className="@container w-full space-y-3">
      {waiting ? (
        <p className="text-sm text-bark-700">
          JobBear hasn’t read this one yet. It usually takes a few seconds, and then the application
          is added or updated for you.
        </p>
      ) : (
        <AddFromEmail email={email} onDone={onDone} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {waiting && (
          <button type="button" className="btn-soft" onClick={() => setChoice('add')}>
            Do it myself
          </button>
        )}
        {!waiting && canLink && (
          <button type="button" className="btn-ghost" onClick={() => setChoice('link')}>
            It’s about one I already have
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (!dismiss.isPending) dismiss.mutate(email.id, { onSuccess: onDone })
          }}
          aria-disabled={dismiss.isPending || undefined}
          aria-busy={dismiss.isPending || undefined}
          className="btn-ghost aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          {dismiss.isPending ? 'Dismissing…' : 'Dismiss'}
        </button>
      </div>
      <p role="alert" className="text-sm font-medium text-berry empty:hidden">
        {dismiss.error ? errorMessage(dismiss.error, 'That didn’t work. Try again.') : ''}
      </p>
    </div>
  )
}

/** Which application the email belongs to and whether it changes the status. */
function LinkToApplication({
  email,
  applications,
  applicationsFailed = false,
  onDone,
  children,
}: ReviewProps & { children: ReactNode }) {
  const apply = useApplyEmail()
  const dismiss = useDismissEmail()
  const busy = apply.isPending || dismiss.isPending

  const likely = likelyApplication(email)
  const [picked, setApplicationId] = useState<string | null>(null)
  const applicationId = picked ?? (likely ? String(likely) : '')
  const target = applications.find((app) => String(app.id) === applicationId)
  // Suggest the status the email implies, if that move is allowed from where the
  // application is now. The user can change it or choose "only link".
  const suggested = statusForClassification(email.classification)
  const [toStatus, setToStatus] = useState<string | null>(null)
  const status =
    toStatus ??
    (suggested && target && isTransitionAllowed(target.status, suggested) ? suggested : LINK_ONLY)
  const [missing, setMissing] = useState(false)

  const saved = target?.id === likely ? target?.company?.name : undefined
  const otherName =
    saved && email.company_guess && !sameName(saved, email.company_guess)
      ? email.company_guess
      : null

  const pickerId = `review-app-${email.id}`
  // Past Applied, the next step belongs to that status, not to the form.
  const asksFinished = email.unfinished && (!target || target.status === 'APPLIED')
  const onApply = (finished?: boolean) => {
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
          to_status:
            status === LINK_ONLY || finished === false ? null : (status as ApplicationStatus),
          finished,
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
    <div className="@container w-full space-y-3">
      {otherName && (
        <p className="max-w-[65ch] text-sm leading-relaxed text-bark-700">
          This email is from <strong className="font-semibold">{otherName}</strong>, but it looks
          like the job you saved under <strong className="font-semibold">{saved}</strong>.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 @lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Select
          id={pickerId}
          searchable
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
            ...(likely && !applications.some((a) => a.id === likely)
              ? [{ value: String(likely), label: `Application #${likely}` }]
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
          onClick={() => onApply(asksFinished ? true : undefined)}
          aria-disabled={busy || undefined}
          aria-busy={apply.isPending || undefined}
          className={`${asksFinished ? 'btn-soft' : 'btn-primary'} aria-disabled:cursor-wait aria-disabled:opacity-70`}
        >
          <Icon name="check" size={16} />
          {apply.isPending ? 'Applying…' : asksFinished ? 'I finished it' : 'Apply to application'}
        </button>
        {asksFinished && (
          <button
            type="button"
            onClick={() => onApply(false)}
            aria-disabled={busy || undefined}
            className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="hourglass" size={16} />
            I’ll finish it later
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-disabled={busy || undefined}
          aria-busy={dismiss.isPending || undefined}
          className="btn-ghost aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          {dismiss.isPending ? 'Dismissing…' : 'Dismiss'}
        </button>
        {children}
      </div>
      <p role="alert" className="text-sm font-medium text-berry empty:hidden">
        {message}
      </p>
    </div>
  )
}
