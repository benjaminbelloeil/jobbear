import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { titleOf } from '../../lib/calendar'
import { isWebLink } from '../../lib/webLink'
import type { CalendarItem } from '../../types'
import Icon from '../Icon'

interface EventActionsProps {
  item: CalendarItem
  onRemove: (item: CalendarItem) => void
  busy: boolean
  /** Why removing it failed. */
  error: string
  className?: string
}

const LINK_LABEL: Partial<Record<CalendarItem['kind'], string>> = {
  ASSESSMENT: 'Open test',
  APPLICATION: 'Finish it',
}

const action =
  'inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-semibold underline-offset-2 hover:underline aria-disabled:cursor-wait aria-disabled:opacity-60 pointer-coarse:min-h-11'

/**
 * The link to the call, test or application, the email a follow-up is about, and a way to take a wrong date off. Removing can't be undone, so it
 * asks once more, in place.
 */
export default function EventActions({
  item,
  onRemove,
  busy,
  error,
  className = '',
}: EventActionsProps) {
  const [asking, setAsking] = useState(false)
  const removeRef = useRef<HTMLButtonElement>(null)
  if (item.kind === 'FOLLOW_UP') {
    return (
      <div className={`flex ${className}`}>
        <Link to={`/applications/${item.application_id}#write`} className={action}>
          <Icon name="mail" size={12} />
          Write email
          <span className="sr-only"> to {item.company}</span>
        </Link>
      </div>
    )
  }
  if (item.id === null) return null
  const name = `${titleOf(item)}, ${item.company}`

  if (asking) {
    return (
      <div
        role="group"
        aria-label={`Remove ${name}?`}
        className={`flex flex-wrap gap-x-3 ${className}`}
      >
        <button
          type="button"
          autoFocus
          aria-disabled={busy || undefined}
          onClick={() => onRemove(item)}
          className={action}
        >
          {busy ? 'Removing…' : 'Remove it'}
        </button>
        <button
          type="button"
          onClick={() => {
            setAsking(false)
            requestAnimationFrame(() => removeRef.current?.focus())
          }}
          className={action}
        >
          Keep
        </button>
        <p role="alert" className="w-full text-xs font-semibold">
          {error}
        </p>
      </div>
    )
  }
  return (
    <div className={`flex flex-wrap items-center gap-x-3 ${className}`}>
      {item.link && isWebLink(item.link) && (
        <a href={item.link} target="_blank" rel="noopener noreferrer" className={action}>
          <Icon name="external" size={12} />
          {LINK_LABEL[item.kind] ?? 'Join call'}
          <span className="sr-only"> for {item.company} (opens in a new tab)</span>
        </a>
      )}
      <button ref={removeRef} type="button" onClick={() => setAsking(true)} className={action}>
        Remove
        <span className="sr-only"> {name}</span>
      </button>
    </div>
  )
}
