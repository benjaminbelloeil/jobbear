import { useMutation } from '@tanstack/react-query'
import { type CSSProperties, type FormEvent, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { LoginRedirectState } from '../auth/RequireAuth'
import { remembered, saveRemember } from '../auth/googleSignIn'
import { lastSignIn, useLastSignIn } from '../auth/lastSignIn'
import { listenForSignIn, sessionReadableSoon } from '../auth/signInHandoff'
import { signupSource } from '../auth/signupSource'
import useToken from '../auth/useToken'
import { usePageTitle } from '../hooks/usePageTitle'
import { isDemo } from '../mode'
import { publicPage } from '../seo/pages'
import type { MagicLinkSent } from '../types'
import LoginBear, { type LoginBearPose } from '../components/LoginBear'
import LoginShowcase from '../components/LoginShowcase'
import BearMark from '../components/BearMark'
import GoogleButton, { LastUsed } from '../components/GoogleButton'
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

type SignInError = 'email' | 'limit' | 'network' | 'server'

// Short on purpose: the message replaces the one-line subtitle, which never wraps.
const ERROR_TEXT: Record<SignInError, string> = {
  email: 'Check the email address.',
  limit: 'Too many tries. Wait an hour.',
  network: "Can't reach the server.",
  server: 'Server error. Try again.',
}

const ERROR_ID = 'login-error'

/** What went wrong, from what api.post threw. */
function toSignInError(error: unknown): SignInError {
  if (error instanceof ApiError) {
    // 422: the backend's EmailStr is stricter than the browser's type="email" (e.g. "a@b").
    if (error.status === 422) return 'email'
    if (error.status === 429) return 'limit'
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

function OrDivider() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-bark-500">
      <span className="h-px flex-1 bg-birch-200" />
      or
      <span className="h-px flex-1 bg-birch-200" />
    </div>
  )
}

const TITLE = publicPage('/login')?.title ?? 'JobBear'

export default function Login() {
  usePageTitle(TITLE)
  const location = useLocation()
  const navigate = useNavigate()
  const token = useToken()
  const destination = destinationFrom(location.state)
  // /login?new, from "Start free": the same form (the first link creates the account),
  // worded for someone who has never been here.
  const isNew = new URLSearchParams(location.search).has('new')

  // The form's own state (controlled inputs).
  // Coming back on a browser you've used before: your email is filled in, the way you signed
  // in last time comes first, and "Keep me signed in" is as you left it.
  const known = useLastSignIn()
  const last = isNew || isDemo() ? null : known
  const [email, setEmail] = useState(last?.email ?? '')
  const [remember, setRemember] = useState(remembered)
  // Set once the link has been requested: the card then says where to look.
  const [sent, setSent] = useState<{ to: string; delivery: MagicLinkSent['delivery'] } | null>(null)
  // Your email link signed you in in another tab, but this tab can't read that session
  // ("Keep me signed in" was off, so it lives in that tab only).
  const [signedInElsewhere, setSignedInElsewhere] = useState(false)

  // The email link opens in a new tab. When it signs in there, it tells this tab
  // (auth/signInHandoff.ts). If this tab can read the session, useToken() below sees it and
  // we go into the app; otherwise we say where you're signed in.
  useEffect(() => {
    if (isDemo()) return
    return listenForSignIn(async () => {
      const readable = await sessionReadableSoon()
      if (!readable) setSignedInElsewhere(true)
      return readable
    })
  }, [])

  // Presentation only: the bear naps until you start signing in, watches the email field
  // and waves at the button.
  const [field, setField] = useState<'email' | null>(null)
  const [atButton, setAtButton] = useState(false)
  // A failed sign-in swaps the subtitle for a short warning (same line, so nothing moves)
  // and gives the card a quick shake; wrong credentials also turn both fields red.
  // Dev preview: /login?error=signin
  const [error, setError] = useState<SignInError | null>(() =>
    import.meta.env.DEV && new URLSearchParams(window.location.search).get('error') === 'signin'
      ? 'server'
      : null,
  )
  const [shaking, setShaking] = useState(error !== null)

  const login = useMutation({
    // Give up after 15 s, so a server that never answers shows "Can't reach the server"
    // instead of "Sending…" forever.
    mutationFn: (address: string) =>
      api.post<MagicLinkSent>(
        '/auth/magic-link',
        { email: address, source: signupSource() },
        { signal: AbortSignal.timeout(15_000) },
      ),
    onSuccess: (result, address) => {
      saveRemember(remember)
      setError(null)
      setSent({ to: address, delivery: result.delivery })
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
    login.mutate(email.trim())
  }
  // How far along the email you've typed (0–1), so the bear's eyes follow the text.
  const [look, setLook] = useState(0)
  const mood: LoginBearPose =
    atButton || sent || signedInElsewhere ? 'waving' : field === 'email' ? 'watching' : 'sleeping'

  // Signed in (just now, or from an earlier visit): go where the user was heading.
  if (token && !isDemo()) return <Navigate to={destination} replace />

  const choosing = !sent && !signedInElsewhere
  const googleFirst = choosing && last?.method === 'google'
  const google = (
    <GoogleButton
      usedLast={last?.method === 'google'}
      email={last?.method === 'google' ? last.email : null}
      onLeave={() => saveRemember(remember)}
      onError={(failure) => {
        setError(toSignInError(failure))
        setShaking(true)
      }}
    />
  )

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
                  {signedInElsewhere
                    ? 'You’re signed in'
                    : sent
                      ? 'Check your email'
                      : isNew
                        ? 'Start free'
                        : last?.email
                          ? 'Welcome back'
                          : 'Sign in'}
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
                  ) : signedInElsewhere ? (
                    'In the tab your link opened.'
                  ) : sent ? (
                    'Your sign-in link is on its way.'
                  ) : isNew ? (
                    'Free to track by hand. No card needed.'
                  ) : googleFirst ? (
                    'Use Google, or get a link by email.'
                  ) : (
                    'No password: we email you a link.'
                  )}
                </p>

                {googleFirst && (
                  <div className="mt-7">
                    {google}
                    <OrDivider />
                  </div>
                )}

                {signedInElsewhere ? (
                  <div className="form-in mt-7 space-y-4 text-center" style={order(2)}>
                    <p className="text-sm leading-relaxed text-bark-700">
                      “Keep me signed in” was off, so the session stays in that tab only. You can
                      close this one.
                    </p>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        setSignedInElsewhere(false)
                        setSent(null)
                        login.reset()
                      }}
                    >
                      Sign in here too
                    </button>
                  </div>
                ) : sent ? (
                  <div className="form-in mt-7 space-y-4 text-center" style={order(2)}>
                    <p className="text-sm leading-relaxed text-bark-700">
                      We sent a link to{' '}
                      <span className="font-semibold break-all text-bark">{sent.to}</span>. Open it
                      on this device to sign in. It works once and expires in 15 minutes.
                    </p>
                    {sent.delivery === 'log' && (
                      <p className="rounded-control bg-honey-50 px-3 py-2 text-sm text-bark-700 ring-1 ring-honey/40 ring-inset">
                        This JobBear doesn't send email: the link is in the server's log (look for
                        “Sign-in link”).
                      </p>
                    )}
                    <p className="text-xs text-bark-500">
                      Nothing arrived? Check spam, or{' '}
                      <button
                        type="button"
                        className="font-semibold text-bark underline underline-offset-4"
                        aria-disabled={login.isPending || undefined}
                        onClick={() => {
                          if (!login.isPending) login.mutate(sent.to)
                        }}
                      >
                        send it again
                      </button>
                      .
                    </p>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        setSent(null)
                        login.reset()
                      }}
                    >
                      Use a different email
                    </button>
                  </div>
                ) : (
                  <form
                    className={`form-in space-y-5 ${googleFirst ? '' : 'mt-7'}`}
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
                    <div className="relative" style={order(0)}>
                      <label className="block">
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
                            aria-invalid={error === 'email' || undefined}
                            aria-describedby={describedBy}
                            className="field"
                            onFocus={() => setField('email')}
                          />
                        </span>
                      </label>
                      {last?.email && (
                        <button
                          type="button"
                          className="absolute -top-1 right-0 rounded-control py-1 text-sm text-bark-700 underline underline-offset-4 hover:text-bark"
                          onClick={() => {
                            lastSignIn.forget()
                            setEmail('')
                            setRemember(false)
                            saveRemember(false)
                            setLook(0)
                          }}
                        >
                          Not you?
                        </button>
                      )}
                    </div>
                    {/* Ticked: the session goes in localStorage and survives closing the browser.
                        Unticked: sessionStorage, so closing the browser signs you out. The choice
                        is applied on /auth/verify, when the link is opened. */}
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
                      {login.isPending
                        ? 'Sending…'
                        : isNew
                          ? 'Email me a link to start'
                          : 'Email me a sign-in link'}
                      {last?.method === 'email' && !login.isPending && <LastUsed onDark />}
                      <Icon
                        name="arrowRight"
                        size={16}
                        className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                      />
                    </button>
                  </form>
                )}

                {!googleFirst && <OrDivider />}
                {choosing && !googleFirst && <div className="mb-3 empty:hidden">{google}</div>}
                <div
                  className={`grid gap-3 ${googleFirst ? 'mt-5' : ''} ${isDemo() || DEMO_URL ? 'grid-cols-2' : 'grid-cols-1'}`}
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
                  <Link
                    to={isNew ? '/login' : '/login?new'}
                    state={location.state}
                    className="group btn-outline-dark py-3"
                  >
                    <Icon name={isNew ? 'user' : 'userPlus'} size={16} />
                    {isNew ? 'Sign in' : 'Sign up'}
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* Under the card, so it covers every way in: the link, Google and signing up. */}
          {choosing && (
            <div className="mt-5 space-y-1 text-center text-xs leading-relaxed text-bark-500">
              <p className="text-balance">
                By continuing, you agree to the{' '}
                <Link
                  to="/terms"
                  className="text-bark-700 underline underline-offset-4 hover:text-bark"
                >
                  terms
                </Link>
                . See the{' '}
                <Link
                  to="/privacy"
                  className="text-bark-700 underline underline-offset-4 hover:text-bark"
                >
                  privacy policy
                </Link>
                .
              </p>
              <p lang="es">
                <Link
                  to="/terminos"
                  className="text-bark-700 underline underline-offset-4 hover:text-bark"
                >
                  Términos
                </Link>{' '}
                y{' '}
                <Link
                  to="/privacidad"
                  className="text-bark-700 underline underline-offset-4 hover:text-bark"
                >
                  aviso de privacidad
                </Link>{' '}
                en español.
              </p>
            </div>
          )}

          <footer
            className="mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm text-bark-500"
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
