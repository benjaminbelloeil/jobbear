import { useRef } from 'react'
import { Link } from 'react-router-dom'

import { focusIfLost } from '../../lib/focus'
import type { SentEmail } from '../../types'
import CompanyTile from '../CompanyTile'
import Icon from '../Icon'
import { useRemoval } from './useRemoval'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

interface SentEmailsProps {
  /** Newest first. */
  emails: SentEmail[]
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
export function SentState({ email }: { email: SentEmail }) {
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
  removable,
  onRemoved,
}: Omit<SentEmailsProps, 'emails'> & { email: SentEmail }) {
  const { reply } = email
  const removal = useRemoval(email, onRemoved)
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start gap-x-3.5 gap-y-3 sm:items-center">
        <CompanyTile name={email.company} />
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-semibold wrap-anywhere">
            <Link to={`/applications/${email.application_id}`} className="hover:underline">
              {email.company}
            </Link>
          </p>
          <p className="text-sm wrap-anywhere text-bark-700">{email.position}</p>
          <p className="mt-0.5 text-sm wrap-anywhere text-bark-500">
            Sent {day.format(new Date(email.sent_at))} to {email.to}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:pl-13.5">
          <SentState email={email} />
          {reply && <ReadReply reply={reply} company={email.company} />}
          {removable && removal.button()}
        </div>
      </div>
      {removable && removal.confirm}
    </li>
  )
}

/** To the answer, on the page of the application it is about, or in the Inbox without one. */
export function ReadReply({
  reply,
  company,
}: {
  reply: NonNullable<SentEmail['reply']>
  company: string
}) {
  return (
    <Link
      to={
        reply.application_id === null
          ? '/inbox'
          : `/applications/${reply.application_id}?email=${reply.email_id}`
      }
      className="btn-soft shrink-0"
    >
      Read the reply <span className="sr-only">from {company}</span>
    </Link>
  )
}
