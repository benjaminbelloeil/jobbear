import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type CSSProperties, type FormEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'

import { api, ApiError, tokenStorage } from '../api/client'
import type { LoginRedirectState } from '../auth/RequireAuth'
import useToken from '../auth/useToken'
import { isDemo } from '../mode'
import type { TokenResponse } from '../types'
import LoginBear, { type LoginBearPose } from '../components/LoginBear'
import LoginShowcase from '../components/LoginShowcase'
import BearMark from '../components/BearMark'
import Icon, { type IconName } from '../components/Icon'

// Fixed positions (not random) so the panel looks the same on every visit and in tests.
const FIREFLIES = [
  { left: '8%', s: 4, t: 15, d: 0, x: 24 },
  { left: '19%', s: 3, t: 12, d: 4.5, x: -18 },
  { left: '31%', s: 5, t: 17, d: 2, x: 30 },
  { left: '44%', s: 3, t: 13, d: 7, x: -26 },
  { left: '57%', s: 4, t: 16, d: 1.2, x: 16 },
  { left: '68%', s: 3, t: 11, d: 5.5, x: -14 },
  { left: '79%', s: 5, t: 18, d: 3.2, x: 22 },
  { left: '90%', s: 3, t: 14, d: 8.5, x: -20 },
]

const HEADLINE = ['Find out which applications', 'actually work.']

// What JobBear does, in three short lines under the headline.
const FEATURES: { icon: IconName; title: string; detail: string }[] = [
  { icon: 'mail', title: 'Reads recruiter emails', detail: 'Gmail, or forward them in' },
  { icon: 'activity', title: 'Keeps every change', detail: 'A full history per application' },
  { icon: 'chart', title: 'Shows what works', detail: 'Reply rates by channel' },
]

const REPO_URL = 'https://github.com/benjaminbelloeil/jobbear'

const order = (i: number) => ({ '--i': i }) as CSSProperties

/** Optional link to the hosted public demo, for the "Try the demo" button in a real build. */
const DEMO_URL = import.meta.env.VITE_DEMO_URL

type SignInError = 'credentials' | 'email' | 'network' | 'server' | 'storage'

// Short on purpose: the message replaces the one-line subtitle, which never wraps.
const ERROR_TEXT: Record<SignInError, string> = {
  credentials: 'Wrong email or password.',
  email: 'Check the email address.',
  network: "Can't reach the server.",
  server: 'Server error. Try again.',
  storage: 'Allow site storage to sign in.',
}

const ERROR_ID = 'login-error'

/** What went wrong, from what api.post threw. */
function toSignInError(error: unknown): SignInError {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'credentials'
    // 422: the backend's EmailStr is stricter than the browser's type="email" (e.g. "a@b").
    if (error.status === 422) return 'email'
    return 'server'
  }
  // fetch() itself failed or timed out: offline, wrong VITE_API_URL, API down, CORS.
  return 'network'
}

/**
 * Where to go after signing in: the page the guard bounced you from, or /dashboard.
 * Only same-site paths count ("//evil.com" is another site), and never /login itself.
 */
function destinationFrom(state: unknown): string {
  const from = (state as LoginRedirectState | null)?.from
  if (!from || !from.pathname.startsWith('/') || from.pathname.startsWith('//')) {
    return '/dashboard'
  }
  if (from.pathname.replace(/\/+$/, '') === '/login') return '/dashboard'
  return `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`
}

export default function Login() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const token = useToken()
  const destination = destinationFrom(location.state)

  // The form's own state (controlled inputs).
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)

  // Presentation only: the bear naps until you start signing in, watches the email field,
  // covers its eyes for the password (peeks when it's shown) and waves at the button.
  const [field, setField] = useState<'email' | 'password' | null>(null)
  const [atButton, setAtButton] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // A failed sign-in swaps the subtitle for a short warning (same line, so nothing moves)
  // and gives the card a quick shake; wrong credentials also turn both fields red.
  // Dev preview: /login?error=signin
  const [error, setError] = useState<SignInError | null>(() =>
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('error') === 'signin'
      ? 'credentials'
      : null,
  )
  const [shaking, setShaking] = useState(error !== null)

  const login = useMutation({
    // Give up after 15 s, so a server that never answers shows "Can't reach the server"
    // instead of "Signing in…" forever.
    mutationFn: (credentials: { email: string; password: string }) =>
      api.post<TokenResponse>('/auth/login', credentials, { signal: AbortSignal.timeout(15_000) }),
    onSuccess: ({ access_token }) => {
      // A fresh session never sees cached data from the last one.
      queryClient.clear()
      // Storing the token re-renders this page through useToken(), and the <Navigate>
      // below sends the user on. One path for "just signed in" and "already signed in".
      if (!tokenStorage.set(access_token, { remember })) {
        setError('storage')
        setShaking(true)
      }
    },
    onError: (failure) => {
      setError(toSignInError(failure))
      setShaking(true)
    },
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // The demo has no accounts and no API: signing in just opens the app.
    if (isDemo()) {
      navigate(destination, { replace: true })
      return
    }
    // While a request is in flight, a second click or Enter does nothing.
    if (login.isPending) return
    login.mutate({ email: email.trim(), password })
  }
  // How far along the email you've typed (0–1), so the bear's eyes follow the text.
  const [look, setLook] = useState(0)
  const mood: LoginBearPose = atButton
    ? 'waving'
    : field === 'password'
      ? showPassword
        ? 'peeking'
        : 'shy'
      : field === 'email'
        ? 'watching'
        : 'sleeping'

  // Signed in (just now, or from an earlier visit): go where the user was heading.
  if (token && !isDemo()) return <Navigate to={destination} replace />

  const credentialsWrong = error === 'credentials'
  // While an error shows, both inputs point at it, so a screen reader reads it with the field.
  const describedBy = error ? ERROR_ID : undefined

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.35fr_1fr]">
      <div className="relative hidden overflow-hidden bg-bark p-12 text-birch-50 lg:flex lg:flex-col">
        {/* Dusk light from the top corner, and fireflies drifting up through the trees. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_60%_at_0%_0%,rgb(233_168_37/0.16),transparent_65%)]"
        />
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {FIREFLIES.map((fly) => (
            <span
              key={fly.left}
              className="firefly"
              style={
                {
                  left: fly.left,
                  '--s': `${fly.s}px`,
                  '--t': `${fly.t}s`,
                  '--d': `${fly.d}s`,
                  '--x': `${fly.x}px`,
                } as CSSProperties
              }
            />
          ))}
        </div>

        <Link
          to="/"
          className="group relative flex items-center gap-3 self-start rounded-control font-display text-xl font-bold"
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-birch transition-transform duration-300 ease-arrive group-hover:-rotate-6">
            <BearMark size={34} />
          </span>
          JobBear
        </Link>

        <div className="relative z-10 mt-[5vh] xl:mt-[10vh]">
          <p className="font-display text-[clamp(2.25rem,3.6vw,4rem)] leading-[1.02] font-extrabold tracking-tight">
            {HEADLINE.map((line, i) => (
              <span key={line} className="mask-line">
                <span style={{ '--d': `${150 + i * 110}ms` } as CSSProperties}>{line}</span>
              </span>
            ))}
          </p>
          <p className="mt-5 max-w-2xl view-in text-lg leading-relaxed text-birch-300 [animation-delay:550ms]">
            JobBear reads recruiter emails, keeps every status change on record, and shows you which
            channels get replies.
          </p>
        </div>

        {/* Three things it does, one line each. Hidden on short screens, where the preview
            below says the same thing. */}
        <ul className="relative z-10 mt-8 hidden max-w-3xl grid-cols-3 gap-px overflow-hidden rounded-panel bg-birch/8 ring-1 ring-birch/10 [@media(min-height:820px)]:grid">
          {FEATURES.map((feature, i) => (
            <li
              key={feature.title}
              className="flex view-in items-start gap-3 bg-bark/60 p-4"
              style={{ animationDelay: `${650 + i * 90}ms` }}
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[0.7rem] bg-honey/15 text-honey ring-1 ring-honey/25 ring-inset">
                <Icon name={feature.icon} size={17} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-birch-50">{feature.title}</span>
                <span className="block text-xs text-birch-300">{feature.detail}</span>
              </span>
            </li>
          ))}
        </ul>

        {/* What it does, shown rather than told: an application moving itself along. */}
        <div className="relative z-10 mt-auto pt-6">
          <LoginShowcase />
        </div>
      </div>

      {/* The form side is the wall: it stands in front of the room and casts a shadow into it.
          A soft honey light and a faint dot texture keep it from reading as a blank page. */}
      <main className="relative z-10 flex items-center justify-center overflow-hidden bg-birch px-4 pt-[4.5rem] pb-6 lg:shadow-[-28px_0_60px_-20px_rgba(0,0,0,0.6)]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_45%_at_50%_30%,rgb(233_168_37/0.16),transparent_70%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgb(42_31_25/0.09)_1px,transparent_1.5px)] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)] bg-size-[20px_20px]"
        />

        <div className="form-in relative w-full max-w-[26rem]">
          {/* The card, with the bear sitting on its top edge watching the form. */}
          <div style={order(0)}>
            <div
              onAnimationEnd={(event) => {
                if (event.animationName === 'card-shake') setShaking(false)
              }}
              className={`relative rounded-[1.75rem] bg-birch-50 px-6 pt-20 pb-7 shadow-[0_40px_80px_-40px_rgba(42,31,25,0.45),0_2px_6px_rgba(42,31,25,0.05)] ring-1 ring-birch-200 sm:px-9 sm:pb-9 ${shaking ? 'card-shake' : ''}`}
            >
              {/* It follows the email as you type, covers its eyes for the password and waves
                at the button. */}
              <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-birch-50 p-1.5 shadow-[0_14px_30px_-14px_rgba(42,31,25,0.5)] ring-1 ring-birch-200">
                <LoginBear pose={mood} look={look} className="h-auto w-28 sm:w-32" />
              </div>

              <div className="form-in">
                <h1 className="text-center text-3xl font-extrabold tracking-tight" style={order(0)}>
                  Welcome back
                </h1>
                {/* One line either way, so the card never moves when the warning appears. */}
                {/* Screen readers: an always-present live region announces each new error
                    (a region that appears together with its text is often missed). */}
                <p id={ERROR_ID} role="alert" className="sr-only">
                  {error ? ERROR_TEXT[error] : ''}
                </p>
                <p
                  aria-hidden={error ? true : undefined}
                  className={`mt-1.5 flex items-center justify-center gap-1.5 text-center whitespace-nowrap ${
                    error ? 'font-medium text-berry' : 'text-bark-500'
                  }`}
                  style={order(1)}
                >
                  {error ? (
                    <>
                      <Icon name="alert" size={16} />
                      {ERROR_TEXT[error]}
                    </>
                  ) : (
                    'Sign in to your den.'
                  )}
                </p>

                <form
                  className="form-in mt-7 space-y-5"
                  style={order(2)}
                  // preventDefault inside: Enter must never do a native GET with the password in the URL.
                  onSubmit={handleSubmit}
                  // The browser checks the fields (required, a real email) before submit. Instead
                  // of its bubble: the field's border turns red (index.css, .field:user-invalid),
                  // the card shakes once, and focus goes to the first field that needs fixing.
                  onInvalidCapture={(event) => {
                    event.preventDefault()
                    const first = event.currentTarget.querySelector<HTMLElement>(':invalid')
                    if (first === event.target) {
                      first.focus()
                      setShaking(true)
                    }
                  }}
                  // Typing again clears the last error.
                  onInput={() => setError(null)}
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setField(null)
                  }}
                >
                  <label className="block" style={order(0)}>
                    <span className="label">Email</span>
                    <span className="field-group mt-1.5">
                      <Icon name="mail" size={16} className="field-icon" />
                      <input
                        type="email"
                        name="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        required
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value)
                          // How far along the email you are, for the bear's eyes.
                          setLook(Math.min(1, event.target.value.length / 28))
                        }}
                        aria-invalid={credentialsWrong || error === 'email' || undefined}
                        aria-describedby={describedBy}
                        className="field"
                        onFocus={() => setField('email')}
                      />
                    </span>
                  </label>
                  {/* A div, not a label: the show/hide button must not join the field's name. */}
                  <div className="relative" style={order(1)}>
                    <label htmlFor="login-password" className="label">
                      Password
                    </label>
                    <span className="field-group mt-1.5">
                      <Icon name="lock" size={16} className="field-icon" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        name="password"
                        autoComplete="current-password"
                        placeholder="••••••••"
                        required
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        aria-invalid={credentialsWrong || undefined}
                        aria-describedby={describedBy}
                        className="field pr-12"
                        onFocus={() => setField('password')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((shown) => !shown)}
                        onFocus={() => setField('password')}
                        aria-label="Show password"
                        aria-pressed={showPassword}
                        className="absolute top-1/2 right-1.5 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-control text-bark-500 transition-colors hover:bg-birch-200 hover:text-bark"
                      >
                        <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                      </button>
                    </span>
                    {/* Last in the DOM so Tab goes email → password → this, but drawn on the
                      label row. */}
                    {/* Self-hosted JobBear has one account, set in your .env, so "forgot it"
                        means resetting the hash there: the guide shows how. */}
                    <a
                      href={`${REPO_URL}/blob/main/docs/self-hosting.md`}
                      target="_blank"
                      rel="noreferrer"
                      className="absolute top-0.5 right-0 rounded-control text-xs font-medium text-bark-500 underline-offset-4 hover:text-bark hover:underline"
                    >
                      Forgot it?
                    </a>
                  </div>
                  {/* Ticked: the token goes in localStorage and survives closing the browser.
                      Unticked: sessionStorage, so closing the browser signs you out. */}
                  <label
                    className="flex items-center gap-2.5 text-sm text-bark-700"
                    style={order(2)}
                  >
                    <input
                      type="checkbox"
                      name="remember"
                      checked={remember}
                      onChange={(event) => setRemember(event.target.checked)}
                      className="checkbox mt-0"
                    />
                    Keep me signed in on this device
                  </label>
                  <button
                    type="submit"
                    // aria-disabled, not disabled: a disabled button drops keyboard focus to
                    // the page. handleSubmit ignores presses while the request is pending.
                    aria-disabled={login.isPending || undefined}
                    aria-busy={login.isPending || undefined}
                    className="btn-sheen group btn-primary w-full py-3 aria-disabled:cursor-wait aria-disabled:opacity-70"
                    style={order(3)}
                    onMouseEnter={() => setAtButton(true)}
                    onMouseLeave={() => setAtButton(false)}
                    onFocus={() => setAtButton(true)}
                    onBlur={() => setAtButton(false)}
                  >
                    {login.isPending ? 'Signing in…' : 'Sign in'}
                    <Icon
                      name="arrowRight"
                      size={16}
                      className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                    />
                  </button>
                </form>

                <div
                  className="my-5 flex items-center gap-3 text-xs text-bark-500"
                  style={order(3)}
                >
                  <span className="h-px flex-1 bg-birch-200" />
                  or
                  <span className="h-px flex-1 bg-birch-200" />
                </div>

                <div
                  className={`grid gap-3 ${isDemo() || DEMO_URL ? 'grid-cols-2' : 'grid-cols-1'}`}
                  style={order(4)}
                >
                  {/* The demo is its own build. Inside it, this opens the app; in a real build it
                      links to the hosted demo when VITE_DEMO_URL is set, and is hidden if not. */}
                  {isDemo() ? (
                    <Link to="/dashboard" className="group btn-soft py-3">
                      <Icon name="laptop" size={16} className="text-honey-800" />
                      Try the demo
                    </Link>
                  ) : (
                    DEMO_URL && (
                      <a href={DEMO_URL} className="group btn-soft py-3">
                        <Icon name="laptop" size={16} className="text-honey-800" />
                        Try the demo
                      </a>
                    )
                  )}
                  {/* No public sign-up yet (one account per self-hosted JobBear); for now this is
                    the founding-pass reservation on the landing page. */}
                  <Link to="/#reserve" className="group btn-outline-dark py-3">
                    <Icon name="userPlus" size={16} />
                    Sign up
                  </Link>
                </div>
              </div>
            </div>
          </div>

          <footer
            className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-bark-500"
            style={order(1)}
          >
            <a
              href={`${REPO_URL}/blob/main/docs/self-hosting.md`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-control hover:text-bark"
            >
              <Icon name="home" size={14} />
              Self-host it free
            </a>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-control hover:text-bark"
            >
              <Icon name="github" size={14} />
              Source on GitHub
            </a>
            <Link to="/" className="rounded-control hover:text-bark">
              jobbear.org
            </Link>
          </footer>
        </div>
      </main>
    </div>
  )
}
