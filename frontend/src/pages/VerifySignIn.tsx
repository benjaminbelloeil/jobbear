import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { api, ApiError, tokenStorage } from '../api/client'
import { announceSignIn } from '../auth/signInHandoff'
import BearMark from '../components/BearMark'
import Icon from '../components/Icon'
import { isDemo } from '../mode'
import type { TokenResponse } from '../types'
import { REMEMBER_KEY } from './Login'

// handedOff: the tab you asked for the link in took over (see auth/signInHandoff.ts).
type Outcome = 'working' | 'handedOff' | 'invalid' | 'network' | 'storage'

const MESSAGE: Record<
  Exclude<Outcome, 'working' | 'handedOff'>,
  { title: string; body: string }
> = {
  invalid: {
    title: 'This link has expired',
    body: 'Sign-in links work once and only for 15 minutes. Ask for a new one.',
  },
  network: {
    title: 'Can’t reach JobBear',
    body: 'The server didn’t answer. Check your connection, then open the link again.',
  },
  storage: {
    title: 'Your browser blocked sign-in',
    body: 'JobBear needs site storage to keep you signed in. Allow it, then ask for a new link.',
  },
}

function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * /auth/verify?token=…: where the emailed sign-in link lands.
 *
 * It trades the one-time token for a session and moves on to the dashboard. The token is
 * sent in a POST from here, not used by the link itself, because email scanners open links
 * to check them; a GET would burn the token before you click.
 *
 * Email links always open in a new tab. Once signed in, this tab tells the tab you asked
 * from (still on /login) so it can go into the app too; if it answers, this tab says you
 * can close it, otherwise it opens the app here as before.
 */
export default function VerifySignIn() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // Read once on the first render: the effect below wipes it from the address bar.
  const [token] = useState(() => params.get('token') ?? '')
  // No token at all is the same as a bad link, so there is nothing to wait for.
  const [outcome, setOutcome] = useState<Outcome>(token || isDemo() ? 'working' : 'invalid')
  // The link works once. React runs effects twice in development, so without this guard
  // the second run would find the token already used and show "expired".
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    // Take the token out of the address bar and history right away.
    window.history.replaceState(null, '', '/auth/verify')
    // The demo has no accounts and no API: any sign-in link just opens the app.
    if (isDemo()) {
      navigate('/dashboard', { replace: true })
      return
    }
    if (!token) return
    api
      .post<TokenResponse>('/auth/magic-link/verify', { token })
      .then(({ access_token }) => {
        queryClient.clear() // a fresh session never sees the last one's cached data
        if (!tokenStorage.set(access_token, { remember: remembered() })) {
          setOutcome('storage')
          return
        }
        return announceSignIn().then((pickedUp) => {
          if (pickedUp) setOutcome('handedOff')
          else navigate('/dashboard', { replace: true })
        })
      })
      .catch((error: unknown) => {
        setOutcome(error instanceof ApiError ? 'invalid' : 'network')
      })
  }, [token, navigate, queryClient])

  return (
    <main className="grid min-h-dvh place-items-center bg-birch px-5">
      <div className="w-full max-w-md text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-birch-50 ring-1 ring-birch-200">
          <BearMark size={40} />
        </span>
        {outcome === 'working' ? (
          <p className="mt-6 text-lg text-bark-700" role="status">
            Signing you in…
          </p>
        ) : outcome === 'handedOff' ? (
          <div role="status" className="mt-6">
            <h1 className="font-display text-2xl font-bold tracking-tight text-balance">
              You’re signed in
            </h1>
            <p className="mt-2 text-bark-700">
              JobBear is open in your other tab. You can close this one.
            </p>
            <Link to="/dashboard" replace className="btn-ghost mt-6">
              Continue in this tab
            </Link>
          </div>
        ) : (
          <div role="alert" className="mt-6">
            <h1 className="font-display text-2xl font-bold tracking-tight text-balance">
              {MESSAGE[outcome].title}
            </h1>
            <p className="mt-2 text-bark-700">{MESSAGE[outcome].body}</p>
            <Link to="/login" className="btn-primary mt-6">
              Get a new link
              <Icon name="arrowRight" size={16} />
            </Link>
          </div>
        )}
      </div>
    </main>
  )
}
