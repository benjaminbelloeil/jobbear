import { Link } from 'react-router-dom'

import { dayLabel, momentOf, timeLabel, titleOf } from '../lib/calendar'
import type { CalendarItem } from '../types'

const month = new Intl.DateTimeFormat(undefined, { month: 'short' })

/** The next dates on the calendar, soonest first. */
export default function ComingUpList({
  items,
  wide = false,
}: {
  items: CalendarItem[]
  /** The card spans the page: two columns on large screens. */
  wide?: boolean
}) {
  return (
    <ol className={`-mx-2 -my-1 grid gap-x-8 gap-y-1 ${wide ? 'xl:grid-cols-2' : ''}`}>
      {items.map((item) => (
        <li key={item.id ?? `${item.kind}-${item.application_id}`} className="min-w-0">
          <Link
            to={`/applications/${item.application_id}${item.kind === 'FOLLOW_UP' ? '#write' : ''}`}
            className="flex items-center gap-3.5 rounded-control px-2 py-2 transition-colors duration-150 hover:bg-white"
          >
            <span aria-hidden className="w-10 shrink-0 text-center">
              <span className="block text-xs font-semibold text-bark-500">
                {month.format(momentOf(item))}
              </span>
              <span className="block font-display text-xl leading-tight font-bold tabular-nums">
                {momentOf(item).getDate()}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 leading-snug font-medium wrap-break-word">
                {titleOf(item)}
              </span>
              <span className="block truncate text-sm text-bark-500">{item.company}</span>
            </span>
            <span className="sr-only">{dayLabel(item)}</span>
            <span className="shrink-0 text-sm text-bark-500 tabular-nums">{timeLabel(item)}</span>
          </Link>
        </li>
      ))}
    </ol>
  )
}
