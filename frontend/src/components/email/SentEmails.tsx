import { useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { useForgetSentEmail } from '../../hooks/useMailbox'
import { errorMessage } from '../../lib/apiErrors'
import { focusIfLost } from '../../lib/focus'
import type { SentEmail } from '../../types'
import CompanyTile from '../CompanyTile'
import { Bin } from '../DangerButton'
import Icon from '../Icon'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

interface SentEmailsProps {
  /** Newest first. */
  emails: SentEmail[]
  /** On one application's own page: its name is known, and the reply opens in place. */
  onOpenReply?: (emailId: number) => void
  /** Each one can be taken off the list. */
  removable?: boolean
  onRemoved?: (email: SentEmail) => void
}

/** The emails sent from JobBear, and whether each one was answered. */
export default function SentEmails({ emails, onRemoved, ...rest }: SentEmailsProps) {
  const list = useRef<HTMLUListElement>(null)
  const removed = (email: SentEmail) => {
    onRemoved?.(email)
    // With the last one gone, the list is too.
    focusIfLost(() => list.current ?? document.getElementById('main'))
  }
  return (
    <ul
      ref={list}
      tabIndex={-1}
      aria-label="Emails you sent"
      className="-my-1 divide-y divide-birch-200 outline-hidden"
    >
      {emails.map((email) => (
        <Row key={email.id} email={email} onRemoved={removed} {...rest} />
      ))}
    </ul>
  )
}

/** Answered, waiting, or nobody knows. The word says it; the colour only helps to find it. */
function State({ email }: { email: SentEmail }) {
  const [icon, tone, text] = email.reply
    ? ([
        'check',
        'bg-pine-50 text-pine-700',
        `Answered ${day.format(new Date(email.reply.received_at))}`,
      ] as const)
    : email.sure
      ? (['clock', 'bg-birch-200/70 text-bark-700', 'No reply yet'] as const)
      : (['alert', 'bg-honey-50 text-honey-800', 'May not have gone out'] as const)
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${tone}`}
    >
      <Icon name={icon} size={13} />
      {text}
    </span>
  )
}

function Row({
  email,
  onOpenReply,
  removable,
  onRemoved,
}: Omit<SentEmailsProps, 'emails'> & { email: SentEmail }) {
  const { reply } = email
  const question = useId()
  const forget = useForgetSentEmail()
  const [asking, setAsking] = useState(false)
  const bin = useRef<HTMLButtonElement>(null)
  const keep = () => {
    setAsking(false)
    forget.reset()
    requestAnimationFrame(() => bin.current?.focus())
  }
  const read = 'btn-soft shrink-0'
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start gap-x-3.5 gap-y-3 sm:items-center">
        <CompanyTile name={email.company} />
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-semibold wrap-anywhere">
            {onOpenReply ? (
              email.subject
            ) : (
              <Link to={`/applications/${email.application_id}`} className="hover:underline">
                {email.company}
              </Link>
            )}
          </p>
          {!onOpenReply && <p className="text-sm wrap-anywhere text-bark-700">{email.position}</p>}
          <p className="mt-0.5 text-sm wrap-anywhere text-bark-500">
            Sent {day.format(new Date(email.sent_at))} to {email.to}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:pl-13.5">
          <State email={email} />
          {reply &&
            (onOpenReply && reply.application_id === email.application_id ? (
              <button type="button" onClick={() => onOpenReply(reply.email_id)} className={read}>
                Read the reply
              </button>
            ) : (
              <Link
                to={
                  reply.application_id === null
                    ? '/inbox'
                    : `/applications/${reply.application_id}?email=${reply.email_id}`
                }
                className={read}
              >
                Read the reply <span className="sr-only">from {email.company}</span>
              </Link>
            ))}
          {removable && (
            <button
              ref={bin}
              type="button"
              aria-expanded={asking}
              aria-label={`Remove the email to ${email.company}`}
              title="Remove"
              onClick={() => (asking ? keep() : setAsking(true))}
              className="btn-ghost px-2.5"
            >
              <Bin />
            </button>
          )}
        </div>
      </div>
      {removable && asking && (
        <div
          role="group"
          aria-labelledby={question}
          className="mt-3 flex view-in flex-wrap items-center justify-between gap-3 rounded-control bg-ember-50 p-4"
        >
          <div className="min-w-0 grow basis-72 text-sm">
            <p id={question} className="font-semibold wrap-anywhere">
              Remove the email to {email.company} from JobBear?
            </p>
            <p className="mt-0.5 max-w-[65ch] text-bark-700">
              The one in your mailbox stays. Your follow-up reminder counts as if this wasn’t sent.
              This can’t be undone.
            </p>
            <p role="alert" className="mt-1 font-medium text-berry empty:hidden">
              {forget.error ? errorMessage(forget.error, 'It wasn’t removed. Try again.') : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" autoFocus onClick={keep} className="btn-soft">
              Keep it
            </button>
            <button
              type="button"
              aria-disabled={forget.isPending || undefined}
              onClick={() => {
                if (forget.isPending) return
                // Not mutate's own onSuccess: the row is gone by then. The error shows above.
                forget.mutateAsync(email.id).then(
                  () => onRemoved?.(email),
                  () => undefined,
                )
              }}
              className="btn-danger py-2.5"
            >
              {forget.isPending ? 'Removing…' : 'Yes, remove it'}
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
