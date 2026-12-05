import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'

/*
 * One loading screen for the whole app. index.html paints the same markup (and holds its
 * CSS, the .ls-* rules) from the first byte, so when React takes over nothing moves: the
 * screen is simply already there, and it fades away once the page is ready.
 *
 * Suspense fallbacks render <RouteLoading />, which only reports "something is loading".
 * The screen itself lives once at the root, so it can fade out after the fallback is gone.
 */

let pending = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Use as a Suspense fallback: marks the app as loading while it's mounted. */
export function RouteLoading() {
  useEffect(() => {
    pending += 1
    emit()
    return () => {
      pending -= 1
      emit()
    }
  }, [])
  return null
}

/** In-app loads shorter than this never show the screen (no flash on fast navigation). */
const SHOW_AFTER_MS = 200
/** Once shown, it stays at least this long, so it never blinks. */
const MIN_VISIBLE_MS = 450
/** Honey tops up (400 ms), then the sheet lifts (760 ms after a 420 ms wait): index.html. */
const LEAVE_MS = 1200

type Phase = 'shown' | 'leaving' | 'hidden'

export default function LoadingScreen() {
  const loading = useSyncExternalStore(subscribe, () => pending > 0)
  // It starts shown: on first load it replaces the identical splash from index.html.
  const [phase, setPhase] = useState<Phase>('shown')
  // On first load the splash has been up since the page started, so it has already had
  // its minimum time on screen and can leave as soon as the page is ready.
  const shownAt = useRef(Number.NEGATIVE_INFINITY)

  useEffect(() => {
    let timer: number | undefined
    if (loading && phase === 'hidden') {
      timer = window.setTimeout(() => {
        shownAt.current = performance.now()
        setPhase('shown')
      }, SHOW_AFTER_MS)
    } else if (loading && phase === 'leaving') {
      timer = window.setTimeout(() => setPhase('shown'), 0)
    } else if (!loading && phase === 'shown') {
      const wait = Math.max(0, MIN_VISIBLE_MS - (performance.now() - shownAt.current))
      timer = window.setTimeout(() => setPhase('leaving'), wait)
    } else if (!loading && phase === 'leaving') {
      timer = window.setTimeout(() => setPhase('hidden'), LEAVE_MS)
    }
    return () => window.clearTimeout(timer)
  }, [loading, phase])

  if (phase === 'hidden') return null
  return <LoadingMarkup leaving={phase === 'leaving'} />
}

const CAPTIONS = ['Opening your den…', 'Reading the latest replies…', 'Lining up your week…']

// Kept as one constant: the Tailwind Prettier plugin trims spaces inside class strings it
// builds from templates, which once turned this into "lsis-leaving".
const LEAVING_CLASS = 'ls is-leaving'

/** Keep in step with the splash in index.html: same elements, same classes. */
function LoadingMarkup({ leaving }: { leaving: boolean }) {
  // The splash's animations began with the page; pick them up at the same point.
  const [sync] = useState(() => ({ '--ls-sync': `-${Math.round(performance.now())}ms` }))
  const level = useRef<SVGGElement>(null)

  // Leaving: top the honey up from wherever the rise has got to, then the sheet lifts
  // (the lift is a CSS transition on .is-leaving, delayed until the honey is full).
  useLayoutEffect(() => {
    const el = level.current
    if (!leaving || !el) return
    const current = getComputedStyle(el).transform
    el.style.animation = 'none'
    el.style.transform = current
    void el.getBoundingClientRect()
    el.style.transition = 'transform 400ms cubic-bezier(0.3, 0, 0.2, 1)'
    el.style.transform = 'translateY(-8px)'
  }, [leaving])

  return (
    <div
      className={leaving ? LEAVING_CLASS : 'ls'}
      role="status"
      aria-label="Loading JobBear"
      aria-hidden={leaving || undefined}
      style={sync as CSSProperties}
    >
      <div className="ls-stage">
        <svg className="ls-jar" viewBox="0 0 64 64" aria-hidden="true">
          <defs>
            <clipPath id="ls-clip">
              <circle cx="15" cy="16" r="11" />
              <circle cx="49" cy="16" r="11" />
              <circle cx="32" cy="36" r="24" />
            </clipPath>
          </defs>
          <g clipPath="url(#ls-clip)">
            <rect width="64" height="64" className="ls-empty" />
            <g ref={level} className="ls-level">
              <g className="ls-wave-back">
                <path
                  className="ls-honey-back"
                  d="M0 3Q8 -1 16 3T32 3T48 3T64 3T80 3T96 3T112 3T128 3V80H0Z"
                />
              </g>
              <g className="ls-wave">
                <path
                  className="ls-honey"
                  d="M0 5Q8 1 16 5T32 5T48 5T64 5T80 5T96 5T112 5T128 5V80H0Z"
                />
              </g>
            </g>
          </g>
          <g fill="#2a1f19">
            <circle cx="15" cy="16" r="5" opacity="0.14" />
            <circle cx="49" cy="16" r="5" opacity="0.14" />
            <ellipse cx="32" cy="45" rx="11" ry="8.5" opacity="0.1" />
            <circle cx="23" cy="31" r="2.6" />
            <circle cx="41" cy="31" r="2.6" />
            <ellipse cx="32" cy="40.5" rx="4.2" ry="3" />
            <path
              d="M32 43.5v2.2M28 46.8q4 3.2 8 0"
              fill="none"
              stroke="#2a1f19"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </g>
        </svg>
        <p className="ls-word">JobBear</p>
        <p className="ls-caption" aria-hidden="true">
          {CAPTIONS.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </p>
      </div>
      <div className="ls-bar" aria-hidden="true" />
    </div>
  )
}
