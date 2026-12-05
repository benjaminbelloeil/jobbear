import { type CSSProperties, useState } from 'react'
import { Link } from 'react-router-dom'

import { motion, useReducedMotion } from 'motion/react'

import LoginBear, { type LoginBearPose } from '../components/LoginBear'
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

const CAPTIONS: Record<LoginBearPose, string> = {
  sleeping: 'Shh, the bear is napping.',
  watching: 'The bear is up. Welcome back.',
  shy: 'No peeking. The bear is covering its eyes.',
  peeking: 'The bear is mostly covering its eyes.',
  waving: 'Go on, then.',
}

const HEADLINE = ['Find out which', 'applications', 'actually work.']

const order = (i: number) => ({ '--i': i }) as CSSProperties

export default function Login() {
  // Presentation only: the bear naps until you start signing in, watches the email field,
  // covers its eyes for the password (peeks when it's shown) and waves at the button.
  const [field, setField] = useState<'email' | 'password' | null>(null)
  const [atButton, setAtButton] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  // How far along the email you've typed (0–1), so the bear's eyes follow the text.
  const [look, setLook] = useState(0)
  const reduce = useReducedMotion() ?? false
  const mood: LoginBearPose = atButton
    ? 'waving'
    : field === 'password'
      ? showPassword
        ? 'peeking'
        : 'shy'
      : field === 'email'
        ? 'watching'
        : 'sleeping'
  const awake = mood !== 'sleeping'

  // TODO(me): controlled form state, submit with api.post<TokenResponse>('/auth/login', ...),
  //           store the token with tokenStorage.set, show errors, navigate to /dashboard.
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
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

        <div className="relative z-10 mt-[8vh] max-w-md xl:mt-[16vh]">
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

        {/* The room: a floor the bear sits on, and the shadow the wall (the form side) casts
            back into it. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-[linear-gradient(to_bottom,transparent,rgb(0_0_0/0.28))]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-32 h-px bg-birch/6"
        />

        <p aria-hidden className="relative z-10 mt-auto max-w-[16rem] text-sm text-birch-300">
          {CAPTIONS[mood]}
        </p>

        {/* The bear sits on the floor at the wall's corner, partly behind it. Awake, it leans
            out to see the form. */}
        <motion.div
          aria-hidden
          className="pointer-events-none absolute -right-20 bottom-8 w-60 xl:-right-24 xl:w-84"
          initial={false}
          animate={{ x: awake ? -48 : 0 }}
          transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 16 }}
        >
          <span className="absolute inset-x-8 -bottom-1 h-8 rounded-[50%] bg-black/45 blur-md" />
          <LoginBear pose={mood} look={look} outlined className="relative h-auto w-full" />
        </motion.div>
      </div>

      {/* The form side is the wall: it stands in front of the room and casts a shadow into it. */}
      <main className="relative z-10 flex items-center justify-center bg-birch px-4 py-12 lg:shadow-[-28px_0_60px_-20px_rgba(0,0,0,0.6)]">
        <div className="form-in w-full max-w-sm">
          <div className="mb-6 lg:hidden" style={order(0)}>
            <LoginBear pose={mood} look={look} className="h-auto w-24" />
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
                  className="field"
                  onFocus={() => setField('email')}
                  // For the bear's eyes only; the form's own state is still yours to add.
                  onInput={(event) => setLook(Math.min(1, event.currentTarget.value.length / 28))}
                />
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
