import { useRef } from 'react'
import { Link } from 'react-router-dom'

import { useUndoChange } from '../hooks/useMutations'
import { errorMessage } from '../lib/apiErrors'
import { SCHEDULING_STATUSES, undoableEvent } from '../lib/statusRules'
import type { ApplicationEmail, StatusEvent } from '../types'
import Icon from './Icon'
import { EVENT_SOURCE_LABELS, STATUS_META } from './statusStyles'

interface HistoryBandProps {
  appId: number
  /** Oldest first, as GET /applications/:id/events returns them. */
  events: StatusEvent[]
  /** The application's emails, to name the one behind a change. */
  emails?: ApplicationEmail[]
  onOpenEmail?: (id: number) => void
  /** What comes next, shown as a dashed final step. Omit when nothing is pending. */
  upNext?: string
  /** A change was undone: the application is back where it was before it. */
  onUndone?: () => void
}

const dateTime = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

// More steps than this don't fit side by side: every undo adds one.
const MAX_ACROSS = 5

/**
 * An application's history as one bark band: each status change left to right on wide
 * screens (top to bottom on phones, or when there are many), the current status in honey, and the next step dashed.
 * The latest change can be undone. It stays in the history, crossed out, and the undo is added.
 */
export default function HistoryBand({
  appId,
  events,
  emails = [],
  onOpenEmail,
  upNext,
  onUndone,
}: HistoryBandProps) {
  const undo = useUndoChange(appId)
  const undoable = undoableEvent(events)
  const byId = new Map(events.map((event) => [event.id, event]))
  const undone = new Set(events.map((event) => event.undoes_id))
  // Shown until the next change: only while the change just undone is the newest thing here.
  const newest = events.reduce<StatusEvent | undefined>(
    (a, b) => (a && a.id > b.id ? a : b),
    undefined,
  )
  const justUndone =
    undo.isSuccess && newest?.undoes_id === undo.variables ? byId.get(undo.variables) : undefined
  const across = events.length + (upNext ? 1 : 0) <= MAX_ACROSS
  const result = useRef<HTMLParagraphElement>(null)
  const failure = useRef<HTMLParagraphElement>(null)
  // A ref, because the second half of a double click arrives before isPending is rendered.
  const sending = useRef(false)

  const handleUndo = (event: StatusEvent) => {
    if (sending.current) return
    sending.current = true
    undo.mutate(event.id, {
      onSuccess: () => {
        onUndone?.()
        // The button is gone now: keep keyboards and screen readers at the outcome.
        result.current?.focus()
      },
      // A 409 refreshes the history, which can take the button away too.
      onError: () => failure.current?.focus(),
      onSettled: () => {
        sending.current = false
      },
    })
  }

  return (
    <section
      aria-labelledby="history-title"
      className="rounded-panel bg-bark p-6 text-birch-50 shadow-[0_30px_60px_-40px_rgba(42,31,25,0.9)] sm:p-8"
    >
      <h2 id="history-title" className="text-lg font-bold tracking-tight">
        History
      </h2>
      <p className="mt-0.5 text-sm text-birch-300">Every change, and what caused it.</p>

      {events.length === 0 ? (
        <p className="mt-6 text-sm text-birch-300">No changes yet.</p>
      ) : (
        <ol
          className={`mt-8 grid gap-7 ${across ? 'md:auto-cols-fr md:grid-flow-col md:gap-0' : ''}`}
        >
          {events.map((event, index) => {
            const last = index === events.length - 1
            // Not always the last one: an email's change is dated when the email came.
            const current = event.id === newest?.id
            const wasUndone = undone.has(event.id)
            const tookBack = event.undoes_id === null ? undefined : byId.get(event.undoes_id)
            const email = emails.find((row) => row.id === event.email_id)
            return (
              <li
                key={event.id}
                className={`relative min-w-0 pl-8 ${across ? 'md:pt-9 md:pr-6 md:pl-0' : ''}`}
              >
                {/* The rail: down to the next step on phones, across to it on wide screens. */}
                {(!last || upNext) && (
                  <span
                    aria-hidden
                    className={`absolute top-4 -bottom-7 left-[5px] w-px ${
                      across
                        ? 'md:top-[5px] md:right-0 md:bottom-auto md:left-5 md:h-px md:w-auto'
                        : ''
                    } ${
                      last
                        ? `border-l border-dashed border-honey/60 ${across ? 'md:border-t md:border-l-0' : ''}`
                        : 'bg-birch/25'
                    }`}
                  />
                )}
                <span
                  aria-hidden
                  className={`absolute top-1 left-0 h-3 w-3 rounded-full ${across ? 'md:top-0' : ''} ${
                    current
                      ? 'bg-honey shadow-[0_0_0_5px_rgb(233_168_37/0.25)]'
                      : 'bg-birch-300 ring-4 ring-bark'
                  }`}
                />
                <p
                  aria-current={current ? 'step' : undefined}
                  className={`font-display text-xl font-bold tracking-tight ${
                    current ? 'text-honey' : wasUndone ? 'text-birch-300 line-through' : ''
                  }`}
                >
                  {STATUS_META[event.to_status].label}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-birch-300">
                  <time dateTime={event.occurred_at}>
                    {dateTime.format(new Date(event.occurred_at))}
                  </time>
                  <span className="rounded-full border border-birch/20 px-2 py-0.5">
                    {EVENT_SOURCE_LABELS[event.source]}
                  </span>
                  {wasUndone && <span className="font-semibold text-birch-50">Undone</span>}
                </p>
                {email && onOpenEmail && (
                  <button
                    type="button"
                    onClick={() => onOpenEmail(email.id)}
                    className="mt-2 block max-w-xs rounded-md text-left text-sm leading-relaxed wrap-anywhere text-birch-50 underline decoration-birch/40 underline-offset-2 hover:decoration-honey"
                  >
                    <span className="sr-only">Open the email: </span>
                    {email.subject || 'No subject'}
                  </button>
                )}
                {tookBack && (
                  <p className="mt-2 text-sm text-birch-300">
                    You undid {STATUS_META[tookBack.to_status].label}.
                  </p>
                )}
                {event.note && (
                  <p className="mt-2 max-w-xs text-sm leading-relaxed wrap-anywhere text-birch-300">
                    {event.note}
                  </p>
                )}
                {event === undoable && (
                  <button
                    type="button"
                    onClick={() => handleUndo(event)}
                    aria-disabled={undo.isPending || undefined}
                    aria-busy={undo.isPending || undefined}
                    className="btn-outline-light mt-3 px-3 py-1.5 aria-disabled:cursor-wait aria-disabled:opacity-70"
                  >
                    <Icon name="undo" size={15} />
                    {undo.isPending ? 'Undoing…' : 'Undo'}
                    <span className="sr-only">: {STATUS_META[event.to_status].label}</span>
                  </button>
                )}
              </li>
            )
          })}
          {upNext && (
            <li className={`relative min-w-0 pl-8 ${across ? 'md:pt-9 md:pl-0' : ''}`}>
              <span
                aria-hidden
                className={`absolute top-1 left-0 h-3 w-3 rounded-full border border-dashed border-honey ${across ? 'md:top-0' : ''}`}
              />
              <p className="font-display text-xl font-bold tracking-tight">{upNext}</p>
              <p className="mt-1 text-xs text-birch-300">Up next</p>
            </li>
          )}
        </ol>
      )}

      <p
        ref={result}
        role="status"
        tabIndex={-1}
        className="mt-6 text-sm text-birch-50 outline-none empty:mt-0"
      >
        {justUndone?.from_status && (
          <>
            Back to {STATUS_META[justUndone.from_status].label}.
            {justUndone.source === 'EMAIL' &&
              SCHEDULING_STATUSES.includes(justUndone.to_status) && (
                <>
                  {' '}
                  If that email had put a date on your calendar, it’s now a question on your{' '}
                  <Link to="/calendar" className="font-medium underline underline-offset-2">
                    Calendar
                  </Link>
                  .
                </>
              )}
          </>
        )}
      </p>
      <p
        ref={failure}
        role="alert"
        tabIndex={-1}
        className="mt-6 text-sm font-medium text-honey outline-none empty:mt-0"
      >
        {undo.error ? errorMessage(undo.error, 'The change wasn’t undone. Try again.') : ''}
      </p>
    </section>
  )
}
