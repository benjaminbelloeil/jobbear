import { useId } from 'react'
import { siGmail, siIcloud } from 'simple-icons'

import { MAILBOX_NAMES, type MailboxChoice, type MailboxId } from '../../lib/mailboxChoice'
import type { ConnectedMailbox } from '../../types'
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
 * Whose mailbox an email goes out from: the connected ones first, by address, then the apps that
 * open a draft. Every option stays on screen with the chosen one lit, so nobody has to wonder why
 * it says Gmail or where to change it.
 */
export default function MailboxPicker({
  accounts,
  account,
  others = [],
  box,
  offered = [],
  disabled,
  onPick,
}: {
  /** The ones JobBear sends from by itself. */
  accounts: readonly ConnectedMailbox[]
  /** The chosen one of those. */
  account: ConnectedMailbox | undefined
  /** Apps to choose from besides those. */
  others?: readonly MailboxId[]
  /** The chosen one of those, when no account is. */
  box?: MailboxId
  /** The ones that could be connected. */
  offered?: readonly MailboxId[]
  disabled: boolean
  onPick: (choice: MailboxChoice) => void
}) {
  const name = useId()
  return (
    <fieldset disabled={disabled}>
      <legend className="label">Send from</legend>
      {accounts.length > 0 && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {accounts.map(({ id, provider, email }) => (
            <label
              key={id}
              className="choice min-w-0 items-center gap-3 px-3 py-2.5 last:odd:col-span-full has-disabled:cursor-wait"
            >
              <input
                type="radio"
                name={name}
                className="sr-only"
                checked={account?.id === id}
                onChange={() => onPick({ box: provider, account: id })}
              />
              <span className="shrink-0">
                <MailboxMark id={provider} size={22} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold wrap-anywhere">{email}</span>
                <span className="flex items-center gap-1 text-xs font-medium text-pine-700">
                  <Icon name="check" size={12} className="shrink-0" />
                  {MAILBOX_NAMES[provider]}, connected
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]">
          {others.map((id) => (
            <label
              key={id}
              className="choice min-w-0 items-center gap-2.5 px-3 py-2.5 has-disabled:cursor-wait"
            >
              <input
                type="radio"
                name={name}
                className="sr-only"
                checked={!account && box === id}
                onChange={() => onPick({ box: id })}
              />
              <span className="shrink-0">
                <MailboxMark id={id} size={22} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{MAILBOX_NAMES[id]}</span>
                <span className="block text-xs text-bark-500">
                  {offered.includes(id) ? 'Not connected' : 'Opens a draft'}
                </span>
              </span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  )
}
