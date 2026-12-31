import { Link } from 'react-router-dom'

import { dayLabel, momentOf, timeLabel, titleOf } from '../lib/calendar'
import type { CalendarItem } from '../types'

/** The colour of the top of each date, the same as its kind of task in "Needs you". */
const TOP: Record<CalendarItem['kind'], string> = {
  INTERVIEW: 'bg-honey text-bark',
  ASSESSMENT: 'bg-heather text-white',
  DECISION: 'bg-pine text-white',
  APPLICATION: 'bg-berry text-white',
  FOLLOW_UP: 'bg-bark text-birch-50',
}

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
            {/* A leaf torn off the calendar. */}
            <span
              aria-hidden
              className="w-11 shrink-0 overflow-hidden rounded-lg border border-birch-300 bg-white text-center"
            >
              <span className={`block text-[0.6875rem] leading-4 font-semibold ${TOP[item.kind]}`}>
                {month.format(momentOf(item))}
              </span>
              <span className="block font-display text-lg leading-6.5 font-bold tabular-nums">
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
