import { type ReactNode, useEffect, useRef } from 'react'

import type { MailboxId } from '../../lib/mailboxChoice'
import { MailboxMark } from './MailboxPicker'

export interface Sent {
  to: string
  subject: string
  /** Undefined when it was tried from more than one mailbox: nobody knows which one sent it. */
  from?: { box: MailboxId; address: string }
  resume?: string
}

/** After an email went out: what was sent, and what happens now. */
export default function SentReceipt({
  sent,
  note,
  onClose,
}: {
  sent: Sent
  note: string
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  // Shorter than the email it replaces, so its top could be left above the screen.
  useEffect(() => {
    // In braces: newer browsers return a promise, which React would take for a cleanup.
    box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  const rows: [string, ReactNode][] = [['Subject', sent.subject]]
  if (sent.from) {
    rows.push([
      'From',
      <span key="from" className="inline-flex max-w-full items-baseline gap-2">
        <span className="shrink-0 self-center">
          <MailboxMark id={sent.from.box} size={16} />
        </span>
        <span className="min-w-0 wrap-anywhere">{sent.from.address}</span>
      </span>,
    ])
  }
  rows.push(['Resume', sent.resume ?? 'None'])
  return (
    <div
      ref={box}
      className="scroll-my-24 overflow-hidden rounded-control border border-pine-200 bg-white"
    >
      <div role="status" className="flex items-start gap-4 bg-pine-50 p-5">
        <svg viewBox="0 0 44 44" width={44} height={44} aria-hidden className="shrink-0">
          <circle cx="22" cy="22" r="22" className="sent-disc fill-pine" />
          <path
            d="m13.500 22.800 5.800 5.800 11.500-12.700"
            pathLength={1}
            className="sent-check fill-none stroke-birch-50"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="min-w-0">
          <p className="font-display text-lg font-bold tracking-tight wrap-anywhere sm:text-xl">
            Sent to {sent.to}.
          </p>
          <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-bark-700">{note}</p>
        </div>
      </div>
      <dl className="divide-y divide-birch-200 px-5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-4 py-3 text-sm">
            <dt className="w-16 shrink-0 text-bark-500">{label}</dt>
            <dd className="min-w-0 font-medium wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t border-birch-200 p-4">
        <button type="button" onClick={onClose} className="btn-primary">
          Done
        </button>
      </div>
    </div>
  )
}
