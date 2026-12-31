import { Link } from 'react-router-dom'

import type { SentEmail } from '../../types'
import Icon from '../Icon'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

interface SentEmailsProps {
  /** Newest first. */
  emails: SentEmail[]
  /** On one application's own page: its name is known, and the reply opens in place. */
  onOpenReply?: (emailId: number) => void
}

/** The emails sent from JobBear, and whether each one was answered. */
export default function SentEmails({ emails, onOpenReply }: SentEmailsProps) {
  return (
    <ul className="divide-y divide-birch-200 overflow-hidden rounded-control border border-birch-300 bg-white">
      {emails.map((email) => (
        <Row key={email.id} email={email} onOpenReply={onOpenReply} />
      ))}
    </ul>
  )
}

function Row({
  email,
  onOpenReply,
}: {
  email: SentEmail
  onOpenReply: SentEmailsProps['onOpenReply']
}) {
  const { reply } = email
  const read = 'btn-soft shrink-0'
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-3 p-4">
      <span
        aria-hidden
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${reply ? 'bg-pine-700 text-white' : 'bg-birch-200 text-bark-700'}`}
      >
        <Icon name={reply ? 'check' : 'send'} size={17} />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium wrap-anywhere">
          {onOpenReply ? (
            email.subject
          ) : (
            <Link to={`/applications/${email.application_id}`} className="hover:underline">
              {email.company}
            </Link>
          )}
        </p>
        <p className="mt-0.5 text-sm wrap-anywhere text-bark-500">
          {!onOpenReply && `${email.position}. `}
          To {email.to}, {day.format(new Date(email.sent_at))}
        </p>
        <p className={`mt-1 text-sm font-medium ${reply ? 'text-pine-700' : 'text-bark-700'}`}>
          {reply
            ? `Answered ${day.format(new Date(reply.received_at))}`
            : email.sure
              ? 'No reply yet'
              : 'May not have gone out'}
        </p>
      </div>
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
    </li>
  )
}
