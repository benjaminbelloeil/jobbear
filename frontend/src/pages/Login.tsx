import { type CSSProperties, useState } from 'react'
import { Link } from 'react-router-dom'

import BearCharacter, { type BearMood } from '../components/BearCharacter'
import BearMark from '../components/BearMark'
import Icon from '../components/Icon'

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

const HEADLINE = ['Find out which', 'applications', 'actually work.']

const order = (i: number) => ({ '--i': i }) as CSSProperties

export default function Login() {
  // Presentation only: the bear naps until you start signing in, and waves at the button.
  const [focused, setFocused] = useState(false)
  const [atButton, setAtButton] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const mood: BearMood = atButton ? 'waving' : focused ? 'idle' : 'sleeping'

  // TODO(me): controlled form state, submit with api.post<TokenResponse>('/auth/login', ...),
  //           store the token with tokenStorage.set, show errors, navigate to /dashboard.
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-bark p-12 text-birch-50 lg:flex lg:flex-col lg:justify-between">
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

        <div className="relative z-10 max-w-md">
          <p className="font-display text-5xl leading-[1.02] font-extrabold tracking-tight">
            {HEADLINE.map((line, i) => (
              <span key={line} className="mask-line">
                <span style={{ '--d': `${150 + i * 110}ms` } as CSSProperties}>{line}</span>
              </span>
            ))}
          </p>
          <p className="mt-5 view-in text-lg leading-relaxed text-birch-300 [animation-delay:550ms]">
            JobBear reads recruiter emails, keeps every status change on record, and shows you which
            channels get replies.
          </p>
        </div>

        {/* The bear dozes in the corner and wakes when you start signing in. */}
        <div className="relative flex items-end justify-between gap-6">
          <p aria-hidden className="pb-2 text-sm text-birch-300">
            {mood === 'sleeping' ? 'Shh, the bear is napping.' : 'The bear is up. Welcome back.'}
          </p>
          <BearCharacter mood={mood} size={150} outlined className="-mb-12 shrink-0" />
        </div>
      </div>

      <main className="flex items-center justify-center px-4 py-12">
        <div className="form-in w-full max-w-sm">
          <div className="mb-6 lg:hidden" style={order(0)}>
            <BearCharacter mood={mood} size={84} title="JobBear" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight" style={order(0)}>
            Sign in
          </h1>
          <p className="mt-1.5 text-bark-500" style={order(1)}>
            Welcome back to your den.
          </p>

          <form
            className="form-in mt-8 space-y-5"
            style={order(2)}
            // Until login is wired, Enter must not do a native GET with the password in the URL.
            onSubmit={(event) => event.preventDefault()}
            onFocus={() => setFocused(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
            }}
          >
            <label className="block" style={order(0)}>
              <span className="label">Email</span>
              <span className="field-group mt-1.5">
                <Icon name="mail" size={16} className="field-icon" />
                <input type="email" name="email" autoComplete="email" className="field" />
              </span>
            </label>
            {/* A div, not a label: the show/hide button must not join the field's name. */}
            <div style={order(1)}>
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
                  className="field pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label="Show password"
                  aria-pressed={showPassword}
                  className="absolute top-1/2 right-1.5 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-control text-bark-500 transition-colors hover:bg-birch-200 hover:text-bark"
                >
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                </button>
              </span>
            </div>
            {/* TODO(me): error message here: <p role="alert" className="text-sm text-berry">…</p> */}
            <button
              type="submit"
              className="btn-sheen group btn-primary w-full py-2.5"
              style={order(2)}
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
        </div>
      </main>
    </div>
  )
}
