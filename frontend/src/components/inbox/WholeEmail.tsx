import { useId, useState } from 'react'

import { useEmailBody } from '../../hooks/useReviewQueue'
import { readableEmail } from '../../lib/readableEmail'
import type { Email } from '../../types'

/**
 * The text of one email, read when it is shown. Always plain text: nothing the sender wrote
 * runs, loads or can be clicked by accident.
 */
export function EmailText({ email }: { email: Pick<Email, 'id' | 'subject' | 'snippet'> }) {
  const body = useEmailBody(email.id, true)
  if (body.isPending) return <p role="status">Opening the email…</p>
  if (body.isError)
    return (
      <p role="alert">
        Couldn’t open the email.{' '}
        <button
          type="button"
          onClick={() => void body.refetch()}
          className="font-medium underline underline-offset-2"
        >
          Try again
        </button>
      </p>
    )
  return (
    <div
      role="region"
      aria-label={`Whole email: ${email.subject}`}
      tabIndex={0}
      className="max-h-96 overflow-y-auto rounded-control bg-birch px-4 py-3 wrap-anywhere whitespace-pre-wrap"
    >
      {readableEmail(body.data.body_text ?? email.snippet ?? '') || 'This email has no text.'}
    </div>
  )
}

/** The two-line preview, and the whole email on request, to decide on more than its opening. */
export default function WholeEmail({ email }: { email: Email }) {
  const [open, setOpen] = useState(false)
  const id = useId()

  return (
    <div className="mt-1.5 max-w-prose text-sm text-bark-700">
      <div id={id}>
        {open ? (
          <EmailText email={email} />
        ) : (
          email.snippet && <p className="line-clamp-2">{email.snippet}</p>
        )}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="-ml-2 inline-flex min-h-11 items-center rounded-control px-2 font-medium text-bark underline underline-offset-2 hover:bg-birch sm:min-h-9"
      >
        {open ? 'Show less' : 'Read the whole email'}
      </button>
    </div>
  )
}
