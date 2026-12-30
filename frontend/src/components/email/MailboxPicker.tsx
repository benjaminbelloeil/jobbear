import { useId } from 'react'
import { siGmail, siIcloud } from 'simple-icons'

import { MAILBOX_NAMES, MAILBOXES, type MailboxId } from '../../lib/mailboxChoice'
import Icon from '../Icon'
import OutlookMark from '../OutlookMark'

/** A mailbox's logo. Decorative: always pair it with the name. */
export function MailboxMark({ id, size = 20 }: { id: MailboxId; size?: number }) {
  if (id === 'outlook') return <OutlookMark size={size} />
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
  gmail,
  onPick,
}: {
  current: MailboxId | undefined
  /** What picking Gmail does: it's the only one JobBear can send from by itself. */
  gmail: string
  onPick: (id: MailboxId) => void
}) {
  const question = useId()
  const details: Record<MailboxId, string> = {
    gmail,
    icloud: 'Opens your Mail app',
    outlook: 'Opens a ready draft',
    other: 'Opens your mail app',
  }
  return (
    <div role="group" aria-labelledby={question}>
      <p id={question} className="font-medium">
        Which mailbox do you want to write from?
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {MAILBOXES.map((id) => (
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
                {details[id]}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
