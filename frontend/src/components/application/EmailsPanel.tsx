import { useState } from 'react'

import { useCopy } from '../../hooks/useCopy'
import { MAILBOX_NAMES } from '../../lib/mailboxChoice'
import { bySubject, INBOXES, onApple, originalEmail } from '../../lib/originalEmail'
import type { ApplicationEmail } from '../../types'
import { MailboxMark } from '../email/MailboxPicker'
import Icon from '../Icon'
import { EmailText } from '../inbox/WholeEmail'
import Panel from '../Panel'
import { CLASSIFICATION_LABELS } from '../statusStyles'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** 'Ana Ruiz <ana@acme.com>' as its name and address. Many senders have only the address. */
function parts(sender: string) {
  const [, name = '', address = ''] = /^\s*"?(.*?)"?\s*<([^<>]+)>\s*$/.exec(sender) ?? []
  return name ? { name, address } : { name: address || sender, address: '' }
}

interface EmailsPanelProps {
  /** Newest first. */
  emails: ApplicationEmail[]
  failed: boolean
  /** The email being read, by id. The page can open one from the history or the next step. */
  open: number | null
  onOpen: (id: number | null) => void
}

/** What the company wrote about one application. Nothing is shown when there is nothing. */
export default function EmailsPanel({ emails, failed, open, onOpen }: EmailsPanelProps) {
  if (emails.length === 0 && !failed) return null
  return (
    <Panel
      title="Emails"
      icon="inbox"
      description={
        failed
          ? undefined
          : `${emails.length === 1 ? 'One email' : `${emails.length} emails`} about this application`
      }
    >
      {failed ? (
        <p className="text-sm text-bark-700">Couldn’t load the emails. Reload to try again.</p>
      ) : (
        <ul className="divide-y divide-birch-200 overflow-hidden rounded-control border border-birch-300 bg-white">
          {emails.map((email) => (
            <Row
              key={email.id}
              email={email}
              isOpen={email.id === open}
              onToggle={() => onOpen(email.id === open ? null : email.id)}
            />
          ))}
        </ul>
      )}
    </Panel>
  )
}

function Row({
  email,
  isOpen,
  onToggle,
}: {
  email: ApplicationEmail
  isOpen: boolean
  onToggle: () => void
}) {
  const { name, address } = parts(email.sender)
  const received = new Date(email.received_at)
  const kind =
    email.classification && email.classification !== 'OTHER'
      ? CLASSIFICATION_LABELS[email.classification]
      : undefined
  return (
    <li>
      <button
        id={`email-${email.id}`}
        type="button"
        aria-expanded={isOpen}
        onClick={onToggle}
        className="flex w-full items-start gap-3.5 p-4 text-left transition-colors duration-150 hover:bg-honey-50/60"
      >
        <span
          aria-hidden
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-bark font-display text-base font-bold text-honey uppercase"
        >
          {/[\p{L}\p{N}]/u.exec(name)?.[0] ?? '@'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-sm font-semibold">{name}</span>
            <time dateTime={email.received_at} className="shrink-0 text-xs text-bark-500">
              {day.format(received)}
            </time>
          </span>
          <span className="mt-0.5 block font-medium wrap-anywhere">
            {email.subject || 'No subject'}
          </span>
          {!isOpen && email.snippet && (
            <span className="mt-0.5 line-clamp-1 text-sm wrap-anywhere text-bark-500">
              {email.snippet}
            </span>
          )}
          {kind && (
            <span className="mt-2 inline-flex rounded-full bg-birch-200/80 px-2.5 py-0.5 text-xs font-medium text-bark-700">
              {kind}
            </span>
          )}
        </span>
        <Icon
          name="chevronDown"
          size={16}
          className={`mt-1 shrink-0 text-bark-500 transition-transform duration-200 ease-arrive ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>
      {isOpen && (
        <div className="view-in px-4 pb-4 sm:pl-[4.375rem]">
          <p className="mb-3 text-xs wrap-anywhere text-bark-500">
            {address && <>{address}, </>}
            {moment.format(received)}
          </p>
          <div className="max-w-prose text-sm text-bark-700">
            <EmailText email={email} />
          </div>
          <Original email={email} />
        </div>
      )}
    </li>
  )
}

const SEARCHED = ['outlook', 'icloud', 'yahoo'] as const
type Searched = (typeof SEARCHED)[number]

/**
 * The way to the original, in the user's own mailbox: JobBear keeps no attachments. A forward
 * says which mailbox that is, so only that one shows.
 */
function Original({ email }: { email: ApplicationEmail }) {
  const { copy } = useCopy()
  const [found, setFound] = useState<{ box: Searched; copied: boolean }>()
  const from = email.forwarded_from
  const links = originalEmail(email.message_id, email.subject)
  const searched = from ? SEARCHED.filter((id) => id === from) : SEARCHED
  // iCloud and Yahoo take plain words.
  const wordsFor = (box: Searched) => (box === 'outlook' ? bySubject(email.subject) : email.subject)
  return (
    <div className="mt-5 border-t border-birch-200 pt-4">
      <p className="text-sm text-bark-700">Open the original to see its attachments.</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {links.gmail && from !== 'outlook' && (
          <a
            href={links.gmail}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in Gmail (opens in a new tab)"
            className="btn-soft"
          >
            <MailboxMark id="gmail" size={16} />
            Gmail
          </a>
        )}
        {links.appleMail && !from && onApple() && (
          <a href={links.appleMail} aria-label="Open in Apple Mail" className="btn-soft">
            <Icon name="mail" size={16} />
            Apple Mail
          </a>
        )}
        {searched.map((id) => (
          <button
            key={id}
            type="button"
            aria-expanded={found?.box === id}
            onClick={() => {
              if (found?.box === id) return setFound(undefined)
              void copy('search', wordsFor(id)).then((copied) => setFound({ box: id, copied }))
            }}
            className="btn-soft aria-expanded:border-honey-600 aria-expanded:bg-honey-50"
          >
            <MailboxMark id={id} size={16} />
            {from ? `Find it in ${MAILBOX_NAMES[id]}` : MAILBOX_NAMES[id]}
          </button>
        ))}
      </div>
      <div role="status">
        {found && (
          <div className="mt-3 view-in rounded-control border border-honey/50 bg-honey-50/70 p-3.5">
            <p className="text-sm font-medium">
              {wordsFor(found.box)
                ? `${found.copied ? 'Copied. Paste this' : 'Copy this, then paste it'} in ${MAILBOX_NAMES[found.box]}’s search box:`
                : `This email has no subject. Search ${MAILBOX_NAMES[found.box]} for its sender.`}
            </p>
            {wordsFor(found.box) && (
              <p className="mt-2 rounded-control bg-white px-3 py-2 text-sm wrap-anywhere text-bark-700 select-all">
                {wordsFor(found.box)}
              </p>
            )}
            <a
              href={INBOXES[found.box]}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary mt-3"
            >
              Open {MAILBOX_NAMES[found.box]}
              <Icon name="external" size={15} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
