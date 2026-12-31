import { Link } from 'react-router-dom'

import type { SentEmail } from '../../types'
import { ReadReply, SentState } from './SentEmails'
import Stamp from './Stamp'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

/** So one or two letters don't leave an empty place, or stretch across the page. */
const ACROSS = ['', 'max-w-lg', 'lg:grid-cols-2', 'md:grid-cols-2 xl:grid-cols-3']

/** The latest emails sent from here, as stamped envelopes. The full list is on Follow-ups. */
export default function SentLetters({ emails }: { emails: SentEmail[] }) {
  return (
    <ul
      aria-label="Emails you sent"
      className={`grid gap-4 ${ACROSS[Math.min(emails.length, 3)] ?? ''}`}
    >
      {emails.map((email) => (
        <li
          key={email.id}
          className="flex min-w-0 flex-col rounded-control border border-birch-300 bg-white p-4"
        >
          <div className="flex items-start justify-between gap-12">
            <div className="min-w-0">
              <p className="font-semibold wrap-anywhere">
                <Link to={`/applications/${email.application_id}`} className="hover:underline">
                  {email.company}
                </Link>
              </p>
              <p className="text-sm wrap-anywhere text-bark-700">{email.position}</p>
              <p className="mt-0.5 text-sm wrap-anywhere text-bark-500">{email.to}</p>
            </div>
            <Stamp state={email.sure ? 'sent' : 'on'} />
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
            <SentState email={email} />
            {email.reply && <ReadReply reply={email.reply} company={email.company} />}
            <span className="ml-auto text-sm text-bark-500">
              Sent {day.format(new Date(email.sent_at))}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}
