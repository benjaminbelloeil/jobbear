import { useRef, useState } from 'react'

import { useCopy } from '../../hooks/useCopy'
import { focusIfLost } from '../../lib/focus'
import { MAILBOX_NAMES } from '../../lib/mailboxChoice'
import { bySubject, INBOXES, onApple, originalEmail } from '../../lib/originalEmail'
import type { ApplicationEmail, SentEmail } from '../../types'
import { MailboxMark } from '../email/MailboxPicker'
import { ReadReply, SentState } from '../email/SentEmails'
import { useRemoval } from '../email/useRemoval'
import Icon from '../Icon'
import { EmailText } from '../inbox/WholeEmail'
import { CLASSIFICATION_LABELS } from '../statusStyles'

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const moment = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** 'Ana Ruiz <ana@acme.com>' as its name and address. Many senders have only the address. */
function parts(sender: string) {
  const [, name = '', address = ''] = /^\s*"?(.*?)"?\s*<([^<>]+)>\s*$/.exec(sender) ?? []
  return name ? { name, address } : { name: address || sender, address: '' }
}

interface EmailThreadProps {
  /** What the company wrote, newest first. */
  received: ApplicationEmail[]
  /** What you wrote from here, newest first. */
  sent: SentEmail[]
  /** What the company wrote didn't load. */
  failed: boolean
  /** The email being read, by id. The page can open one from the history or the next step. */
  open: number | null
  onOpen: (id: number | null) => void
  /** Opens a received email and goes to it. */
  onShow: (id: number) => void
}

/** Both sides of the conversation about one application, newest first. */
export default function EmailThread({
  received,
  sent,
  failed,
  open,
  onOpen,
  onShow,
}: EmailThreadProps) {
  const list = useRef<HTMLUListElement>(null)
  const thread = [
    ...received.map((email) => ({
      at: Date.parse(email.received_at),
      key: `in-${email.id}`,
      email,
    })),
    ...sent.map((mine) => ({ at: Date.parse(mine.sent_at), key: `out-${mine.id}`, mine })),
  ].sort((a, b) => b.at - a.at)
  if (thread.length === 0 && !failed) return null
  return (
    <>
      {failed && (
        <p className="mb-3 text-sm text-bark-700">
          Couldn’t load the emails they sent you. Reload to try again.
        </p>
      )}
      {thread.length > 0 && (
        <ul
          ref={list}
          tabIndex={-1}
          aria-label="Emails, newest first"
          className="overflow-hidden rounded-control border border-birch-300 bg-white outline-hidden"
        >
          {thread.map((item) =>
            'mine' in item ? (
              <Sent
                key={item.key}
                email={item.mine}
                onShow={onShow}
                // With the last one gone, the list is too.
                onRemoved={() => focusIfLost(() => list.current ?? document.getElementById('main'))}
              />
            ) : (
              <Received
                key={item.key}
                email={item.email}
                isOpen={item.email.id === open}
                onToggle={() => onOpen(item.email.id === open ? null : item.email.id)}
              />
            ),
          )}
        </ul>
      )}
    </>
  )
}

/** A thread from one sender down to the next. */
const ROW =
  'relative not-last:after:absolute not-last:after:top-15 not-last:after:-bottom-3 not-last:after:left-9 not-last:after:w-px not-last:after:bg-birch-300'

/** One you wrote. Its text stays in your own mailbox, so there is nothing to open here. */
function Sent({
  email,
  onShow,
  onRemoved,
}: {
  email: SentEmail
  onShow: (id: number) => void
  onRemoved: () => void
}) {
  const { reply } = email
  const removal = useRemoval(email, onRemoved)
  return (
    <li className={`${ROW} p-4`}>
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-honey text-bark"
        >
          <Icon name="send" size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate text-sm" title={email.to}>
              <span className="font-semibold">You</span>{' '}
              <span className="text-bark-500">to {email.to}</span>
            </p>
            <time dateTime={email.sent_at} className="shrink-0 text-xs text-bark-500">
              {day.format(new Date(email.sent_at))}
            </time>
          </div>
          <p className="mt-0.5 font-medium wrap-anywhere">{email.subject}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <SentState email={email} />
            {reply &&
              (reply.application_id === email.application_id ? (
                <button type="button" onClick={() => onShow(reply.email_id)} className="btn-soft">
                  Read the reply
                </button>
              ) : (
                <ReadReply reply={reply} company={email.company} />
              ))}
          </div>
        </div>
        {/* As wide as the arrow on the others, so the dates line up. */}
        {removal.button('-mx-2.5 -my-1.5 w-9 shrink-0')}
      </div>
      {/* Over the line to the next email. */}
      <div className="relative z-1">{removal.confirm}</div>
    </li>
  )
}

function Received({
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
    <li className={ROW}>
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
