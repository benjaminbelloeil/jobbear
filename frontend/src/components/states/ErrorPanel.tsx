import { useState } from 'react'

import BearCharacter from '../BearCharacter'
import Icon from '../Icon'

interface ErrorPanelProps {
  error: unknown
  onRetry?: () => void
  /** What failed to load, e.g. "your applications". */
  what?: string
  /** Smaller variant for use inside a panel. */
  compact?: boolean
}

/** A request failed: say what, why if we can tell, and offer one way forward. */
export default function ErrorPanel({ error, onRetry, what, compact = false }: ErrorPanelProps) {
  // A short spin on the icon so a click visibly did something, even if the retry is fast.
  const [spinning, setSpinning] = useState(false)
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  const detail = import.meta.env.DEV && error instanceof Error ? error.message : undefined

  const title = offline ? 'You’re offline' : `We couldn’t load ${what ?? 'this page'}`
  const body = offline
    ? 'JobBear can’t reach its server without a connection. Reconnect, then try again.'
    : 'The server didn’t answer as expected. Your data is safe; trying again usually fixes it.'

  return (
    <div
      role="alert"
      className={`flex view-in flex-col items-center rounded-panel border border-berry/25 bg-berry-50/60 text-center ${
        compact ? 'px-4 py-8' : 'px-6 py-14'
      }`}
    >
      <span className="relative">
        <BearCharacter mood="idle" size={compact ? 64 : 92} />
        <span className="absolute -right-1 bottom-1 grid h-8 w-8 place-items-center rounded-full bg-berry text-birch-50 ring-4 ring-birch">
          <Icon name={offline ? 'offline' : 'alert'} size={15} />
        </span>
      </span>
      <p className={`mt-4 font-display font-bold ${compact ? 'text-base' : 'text-xl'}`}>{title}</p>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-bark-700">{body}</p>
      {onRetry && (
        <button
          type="button"
          onClick={() => {
            setSpinning(true)
            window.setTimeout(() => setSpinning(false), 600)
            onRetry()
          }}
          className="btn-primary mt-6"
        >
          <Icon
            name="refresh"
            size={16}
            className={`transition-transform duration-600 ease-arrive motion-reduce:transition-none ${
              spinning ? 'rotate-360' : ''
            }`}
          />
          Try again
        </button>
      )}
      {detail && <p className="mt-5 max-w-md font-mono text-xs break-words text-berry">{detail}</p>}
    </div>
  )
}
