import { type CSSProperties, useState } from 'react'
import { Link } from 'react-router-dom'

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

export default function Login() {
  // Presentation only: the bear naps until you start signing in, watches the email field,
  // covers its eyes for the password (peeks when it's shown) and waves at the button.
  const [field, setField] = useState<'email' | 'password' | null>(null)
  const [atButton, setAtButton] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // A wrong sign-in turns both fields red, swaps the subtitle for a short warning (same
  // line, so nothing moves) and gives the card a quick shake. Dev preview: /login?error=signin
  const [signInFailed, setSignInFailed] = useState(
    () =>
      import.meta.env.DEV && new URLSearchParams(window.location.search).get('error') === 'signin',
  )
  const [shaking, setShaking] = useState(signInFailed)
  // TODO(me): call this when POST /auth/login answers 401 (email and password don't match).
  const failSignIn = () => {
    setSignInFailed(true)
    setShaking(true)
  }
  void failSignIn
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

  // TODO(me): controlled form state, submit with api.post<TokenResponse>('/auth/login', ...),
  //           store the token with tokenStorage.set, show errors, navigate to /dashboard.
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
                <p
                  role={signInFailed ? 'alert' : undefined}
                  className={`mt-1.5 flex items-center justify-center gap-1.5 text-center whitespace-nowrap ${
                    signInFailed ? 'font-medium text-berry' : 'text-bark-500'
                  }`}
                  style={order(1)}
                >
                  {signInFailed ? (
                    <>
                      <Icon name="alert" size={16} />
                      Wrong email or password.
                    </>
                  ) : (
                    'Sign in to your den.'
                  )}
                </p>

                <form
                  className="form-in mt-7 space-y-5"
                  style={order(2)}
                  // Until login is wired, Enter must not do a native GET with the password in the URL.
                  onSubmit={(event) => event.preventDefault()}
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
                  // Typing again clears a wrong sign-in.
                  onInput={() => setSignInFailed(false)}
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
                        aria-invalid={signInFailed || undefined}
                        className="field"
                        onFocus={() => setField('email')}
                        // For the bear's eyes only; the form's own state is still yours to add.
                        onInput={(event) =>
                          setLook(Math.min(1, event.currentTarget.value.length / 28))
                        }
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
                        aria-invalid={signInFailed || undefined}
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
                  {/* TODO(me): keep the session longer when this is ticked (read `remember`). */}
                  <label
                    className="flex items-center gap-2.5 text-sm text-bark-700"
                    style={order(2)}
                  >
                    <input type="checkbox" name="remember" className="checkbox mt-0" />
                    Keep me signed in on this device
                  </label>
                  <button
                    type="submit"
                    className="btn-sheen group btn-primary w-full py-3"
                    style={order(3)}
                    onMouseEnter={() => setAtButton(true)}
                    onMouseLeave={() => setAtButton(false)}
                    onFocus={() => setAtButton(true)}
                    onBlur={() => setAtButton(false)}
                  >
                    Sign in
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

                <div className="grid grid-cols-2 gap-3" style={order(4)}>
                  {/* TODO(me): once the route guard exists, point this at the public demo route. */}
                  <Link to="/dashboard" className="group btn-soft py-3">
                    <Icon name="laptop" size={16} className="text-honey-800" />
                    Try the demo
                  </Link>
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
