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

/** The first step of an email: whose mailbox it goes out from. One press, and it's remembered. */
export default function MailboxPicker({
  current,
  connected,
  offered,
  onPick,
}: {
  current: MailboxId | undefined
  /** The one JobBear sends from by itself. */
  connected: MailboxId | undefined
  /** The ones that could be connected to do that. */
  offered: readonly MailboxId[]
  onPick: (id: MailboxId) => void
}) {
  const question = useId()
  const details: Record<MailboxId, string> = {
    gmail: 'Opens a ready draft',
    icloud: 'Opens your Mail app',
    outlook: 'Opens a ready draft',
    yahoo: 'Opens your mail app',
    other: 'Opens your mail app',
  }
  // Yahoo's own page can't open a draft, so without sending it is the same as Other.
  const shown = MAILBOXES.filter((id) => id !== 'yahoo' || offered.includes(id) || connected === id)
  return (
    <div role="group" aria-labelledby={question}>
      <p id={question} className="font-medium">
        Which mailbox do you want to write from?
      </p>
      <div
        className={`mt-3 grid grid-cols-2 gap-3 ${shown.length > 4 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}
      >
        {shown.map((id) => (
          <button
            key={id}
            type="button"
            autoFocus={id === (current ?? MAILBOXES[0])}
            onClick={() => onPick(id)}
            className="flex min-w-0 flex-col items-start gap-3 rounded-control border border-birch-300 bg-white p-4 text-left transition-colors duration-200 hover:border-bark-400 hover:bg-honey-50"
          >
            <MailboxMark id={id} size={28} />
            <span className="min-w-0">
              <span className="block font-semibold">{MAILBOX_NAMES[id]}</span>
              <span className="mt-0.5 block text-sm wrap-anywhere text-bark-500">
                {id === connected
                  ? 'Sends from JobBear'
                  : offered.includes(id)
                    ? 'Connect it to send from here'
                    : details[id]}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
