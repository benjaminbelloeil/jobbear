import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react'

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
/** Matches the .ls fade-out in index.html. */
const LEAVE_MS = 500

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
  return (
    <div
      className={leaving ? LEAVING_CLASS : 'ls'}
      role="status"
      aria-label="Loading JobBear"
      aria-hidden={leaving || undefined}
      style={sync as CSSProperties}
    >
      <div className="ls-stage">
        <div className="ls-den">
          <span className="ls-glow" />
          <span className="ls-disc" />
          <svg className="ls-orbit" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="47" />
            <circle cx="50" cy="50" r="47" className="ls-arc" />
          </svg>
          <svg className="ls-bear" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="15" cy="16" r="11" fill="#2a1f19" />
            <circle cx="49" cy="16" r="11" fill="#2a1f19" />
            <circle cx="15" cy="16" r="5" fill="#e9a825" />
            <circle cx="49" cy="16" r="5" fill="#e9a825" />
            <circle cx="32" cy="36" r="24" fill="#2a1f19" />
            <ellipse cx="32" cy="45" rx="11" ry="8.5" fill="#e9a825" />
            <ellipse cx="32" cy="40.5" rx="4.2" ry="3" fill="#2a1f19" />
            <g className="ls-eyes">
              <circle cx="23" cy="31" r="2.6" fill="#f3f4ef" />
              <circle cx="41" cy="31" r="2.6" fill="#f3f4ef" />
            </g>
          </svg>
        </div>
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
