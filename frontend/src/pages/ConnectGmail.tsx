import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { takeTrip } from '../auth/connectGmail'
import PageHeader from '../components/PageHeader'
import type { Mailbox } from '../types'

// The API answers with one of these names (backend: CONNECT_REFUSALS).
const PROBLEMS = {
  cancelled: 'You didn’t connect Gmail. Nothing was changed.',
  expired: 'This took too long, or it was started in another tab. Start again.',
  permission:
    'The box that lets JobBear send email was left empty. Start again and tick it on Google’s page.',
  google: 'Google didn’t finish the connection. Nothing was changed. Try again.',
  pass: 'Sending from JobBear needs a pass, and yours has ended. Nothing was connected.',
  network: 'The server didn’t answer. Check your connection and start again.',
} as const
type Problem = keyof typeof PROBLEMS

function toProblem(error: unknown): Problem {
  if (!(error instanceof ApiError)) return 'network'
  if (error.status === 402) return 'pass'
  return typeof error.detail === 'string' && Object.hasOwn(PROBLEMS, error.detail)
    ? (error.detail as Problem)
    : 'google'
}

/** /auth/gmail?code=…&state=…: where Google sends you back after connecting Gmail. */
export default function ConnectGmail() {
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
    if (answer.error) return answer.error === 'access_denied' ? 'cancelled' : 'google'
    return answer.code && answer.state ? null : 'expired'
  })
  // The code works once, and React runs effects twice in development.
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    window.history.replaceState(null, '', '/auth/gmail')
    const trip = takeTrip()
    const { code, state, error } = answer
    if (error || !code || !state) return
    api
      .post<Mailbox>('/mailbox/connect/finish', { code, state, flow: trip?.flow ?? 'missing' })
      .then((mailbox) => {
        queryClient.setQueryData(queryKeys.mailbox.all, mailbox)
        // Only a page of ours: "//evil.example" would be another website.
        const back = trip?.back ?? ''
        navigate(/^\/(?!\/)/.test(back) ? back : '/follow-ups', { replace: true })
      })
      .catch((failure: unknown) => setProblem(toProblem(failure)))
  }, [answer, navigate, queryClient])

  return problem ? (
    <div role="alert">
      <PageHeader title="Gmail isn’t connected" description={PROBLEMS[problem]} />
      <Link to="/settings?tab=email" className="btn-primary">
        Back to email settings
      </Link>
    </div>
  ) : (
    <p role="status" className="text-lg text-bark-700">
      Connecting Gmail…
    </p>
  )
}
