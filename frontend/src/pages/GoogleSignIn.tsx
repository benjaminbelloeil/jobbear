import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { api, ApiError, tokenStorage } from '../api/client'
import { remembered, takeFlow } from '../auth/googleSignIn'
import { lastSignIn } from '../auth/lastSignIn'
import { signupSource } from '../auth/signupSource'
import SignInShell, { SignInProblem, SigningIn } from '../components/SignInShell'
import { clippedJob } from '../lib/clippedJob'
import { CONNECT_PATH, extensionKey } from '../lib/extensionLink'
import type { TokenResponse } from '../types'

const PROBLEMS = {
  cancelled: {
    title: 'You didn’t sign in',
    body: 'Google sign-in was cancelled. You can try again, or get a link by email.',
  },
  expired: {
    title: 'That took too long',
    body: 'This Google sign-in has expired or was started in another tab. Start again.',
  },
  unverified: {
    title: 'Google hasn’t confirmed your email',
    body: 'Confirm the address in your Google account first, or get a sign-in link by email.',
  },
  no_account: {
    title: 'There’s no account for this email',
    body: 'New accounts are closed right now. If you already have one, use its email address.',
  },
  linked: {
    title: 'This account uses another Google account',
    body: 'Sign in with the Google account you used before, or get a link by email.',
  },
  limit: {
    title: 'Too many tries',
    body: 'Wait an hour, then try again.',
  },
  google: {
    title: 'Google sign-in didn’t work',
    body: 'Nothing was changed. Try again, or get a sign-in link by email.',
  },
  network: {
    title: 'Can’t reach JobBear',
    body: 'The server didn’t answer. Check your connection and start again.',
  },
  storage: {
    title: 'Your browser blocked sign-in',
    body: 'JobBear needs site storage to keep you signed in. Allow it, then try again.',
  },
} as const

type Problem = keyof typeof PROBLEMS

function toProblem(error: unknown): Problem {
  if (!(error instanceof ApiError)) return 'network'
  // The API answers with one of the names above (backend: GOOGLE_REFUSALS).
  return typeof error.detail === 'string' && Object.hasOwn(PROBLEMS, error.detail)
    ? (error.detail as Problem)
    : 'google'
}

/** /auth/google?code=…&state=…: where Google sends people back. Trades the code for a session. */
export default function GoogleSignIn() {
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
    window.history.replaceState(null, '', '/auth/google')
    const flow = takeFlow()
    const { code, state, error } = answer
    if (error || !code || !state) return
    // Without the note this browser didn't start the sign-in; the API refuses an unknown one.
    api
      .post<TokenResponse>('/auth/google/finish', {
        code,
        state,
        flow: flow ?? 'missing',
        source: signupSource(),
      })
      .then(({ access_token }) => {
        queryClient.clear() // a fresh session never sees the last one's cached data
        if (tokenStorage.set(access_token, { remember: remembered() })) {
          void lastSignIn.save('google')
          // Google's page took this tab away, so /login no longer knows where you were going.
          const next = extensionKey()
            ? CONNECT_PATH
            : clippedJob()
              ? '/applications/new'
              : '/dashboard'
          navigate(next, { replace: true })
        } else setProblem('storage')
      })
      .catch((failure: unknown) => setProblem(toProblem(failure)))
  }, [answer, navigate, queryClient])

  return (
    <SignInShell>
      {problem ? <SignInProblem {...PROBLEMS[problem]} action="Back to sign in" /> : <SigningIn />}
    </SignInShell>
  )
}
