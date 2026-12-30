import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { takeTrip } from '../auth/connectMailbox'
import PageHeader from '../components/PageHeader'
import { readMailbox } from '../hooks/useMailbox'
import { MAILBOX_NAMES } from '../lib/mailboxChoice'
import type { Mailbox } from '../types'

// The API answers with one of these names (backend: CONNECT_REFUSALS).
const PROBLEMS = {
  cancelled: 'You didn’t connect it. Nothing was changed.',
  expired: 'This took too long, or it was started in another tab. Start again.',
  permission:
    'Permission to send email wasn’t given. Start again and allow it on the next page. If there is a box for sending email, tick it.',
  provider: 'The connection wasn’t finished. Nothing was changed. Try again.',
  pass: 'Sending from JobBear needs a pass, and yours has ended. Nothing was connected.',
  network: 'The server didn’t answer. Check your connection and start again.',
} as const
type Problem = keyof typeof PROBLEMS

function toProblem(error: unknown): Problem {
  if (!(error instanceof ApiError)) return 'network'
  if (error.status === 402) return 'pass'
  return typeof error.detail === 'string' && Object.hasOwn(PROBLEMS, error.detail)
    ? (error.detail as Problem)
    : 'provider'
}

/** /auth/gmail or /auth/outlook?code=…&state=…: back here after connecting your mailbox. */
export default function ConnectMailbox({ provider }: { provider: 'gmail' | 'outlook' }) {
  const name = MAILBOX_NAMES[provider]
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // Read once: the effect below wipes them from the address bar.
  const [answer] = useState(() => ({
    code: params.get('code'),
    state: params.get('state'),
    error: params.get('error'),
  }))
  const [problem, setProblem] = useState<Problem | null>(() => {
    if (answer.error) return answer.error === 'access_denied' ? 'cancelled' : 'provider'
    return answer.code && answer.state ? null : 'expired'
  })
  // The code works once, and React runs effects twice in development.
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    window.history.replaceState(null, '', `/auth/${provider}`)
    const trip = takeTrip()
    const { code, state, error } = answer
    if (error || !code || !state) return
    api
      .post<Mailbox>('/mailbox/connect/finish', { code, state, flow: trip?.flow ?? 'missing' })
      .then((mailbox) => {
        queryClient.setQueryData(queryKeys.mailbox.all, readMailbox(mailbox))
        // Only a page of ours: "//evil.example" would be another website.
        const back = trip?.back ?? ''
        navigate(/^\/(?!\/)/.test(back) ? back : '/follow-ups', { replace: true })
      })
      .catch((failure: unknown) => setProblem(toProblem(failure)))
  }, [answer, navigate, provider, queryClient])

  return problem ? (
    <div role="alert">
      <PageHeader title={`${name} isn’t connected`} description={PROBLEMS[problem]} />
      {provider === 'outlook' && problem === 'cancelled' && (
        <p className="mb-6 max-w-[60ch] text-bark-700">
          With a work or school account, your organization may have to approve JobBear first. A
          personal Outlook account doesn’t need that.
        </p>
      )}
      <Link to="/settings?tab=email" className="btn-primary">
        Back to email settings
      </Link>
    </div>
  ) : (
    <p role="status" className="text-lg text-bark-700">
      Connecting {name}…
    </p>
  )
}
