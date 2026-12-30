import { useId } from 'react'
import { siGmail, siIcloud } from 'simple-icons'

import { MAILBOX_NAMES, MAILBOXES, type MailboxId } from '../../lib/mailboxChoice'
import Icon from '../Icon'
import OutlookMark from '../OutlookMark'

/** A mailbox's logo. Decorative: always pair it with the name. */
export function MailboxMark({ id, size = 20 }: { id: MailboxId; size?: number }) {
  if (id === 'outlook') return <OutlookMark size={size} />
  if (id === 'yahoo') {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
        <rect width="24" height="24" rx="5" fill="#6001d2" />
        <path
          fill="#fff"
          d="M4 7h3.300l2.200 5.200L11.700 7H15l-5 11.500H6.800l1.300-3zM16.600 5h3.300l-1.700 7.500h-2.600zM16.700 13.800a1.700 1.700 0 1 1 0 3.400 1.700 1.700 0 0 1 0-3.400z"
        />
      </svg>
    )
  }
  if (id === 'other') return <Icon name="mail" size={size} className="text-bark-500" />
  const logo = id === 'gmail' ? siGmail : siIcloud
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path d={logo.path} fill={`#${logo.hex}`} />
    </svg>
  )
}

/**
 * Whose mailbox an email goes out from. Every option stays on screen with the chosen one lit, so
 * nobody has to wonder why it says Gmail or where to change it.
 */
export default function MailboxPicker({
  value,
  connected,
  offered,
  disabled,
  onPick,
}: {
  value: MailboxId | undefined
  /** The one JobBear sends from by itself. */
  connected: MailboxId | undefined
  /** The ones that could be connected to do that. */
  offered: readonly MailboxId[]
  disabled: boolean
  onPick: (id: MailboxId) => void
}) {
  const name = useId()
  // Yahoo's own page can't open a draft, so without sending it is the same as Other.
  const shown = MAILBOXES.filter(
    (id) => id !== 'yahoo' || offered.includes(id) || connected === id || value === id,
  )
  return (
    <fieldset disabled={disabled}>
      <legend className="label">Send from</legend>
      <div
        className={`mt-2 grid grid-cols-2 gap-2 ${shown.length > 4 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}
      >
        {shown.map((id) => (
          <label
            key={id}
            className="choice min-w-0 items-center gap-2.5 px-3 py-2.5 has-disabled:cursor-wait"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === id}
              onChange={() => onPick(id)}
            />
            <span className="shrink-0">
              <MailboxMark id={id} size={22} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{MAILBOX_NAMES[id]}</span>
              {id === connected ? (
                <span className="flex items-center gap-1 text-xs font-medium text-pine-700">
                  <Icon name="check" size={12} className="shrink-0" />
                  Connected
                </span>
              ) : (
                <span className="block text-xs text-bark-500">
                  {offered.includes(id) ? 'Not connected' : 'Opens a draft'}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
