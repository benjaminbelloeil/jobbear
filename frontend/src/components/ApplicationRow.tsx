import { Link } from 'react-router-dom'

import { NEEDS_YOU } from '../lib/statusRules'
import type { Application } from '../types'
import NextStep from './NextStep'
import StatusBadge from './StatusBadge'

interface ApplicationRowProps {
  application: Application
}

// applied_at is a plain date ("2026-09-14"): format in UTC so it never shifts a day.
// last_activity_at is a real timestamp: format in the viewer's time zone.
const plainDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const localDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

/**
 * One <tr> in the applications table. The company cell links to the detail page.
 * Very long names stop at two lines, so the other columns stay in view; the detail page and
 * the tooltip have the whole name.
 */
export default function ApplicationRow({ application }: ApplicationRowProps) {
  const company = application.company?.name ?? 'Unknown company'
  return (
    <tr className="relative transition-colors hover:bg-birch has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-bark has-focus-visible:outline-solid">
      <td className="max-w-56 min-w-32 px-4 py-3.5">
        <Link
          to={`/applications/${application.id}`}
          className="font-medium after:absolute after:inset-0 focus-visible:outline-hidden"
        >
          <span title={company} className="line-clamp-2 wrap-anywhere">
            {company}
          </span>
        </Link>
      </td>
      <td className="max-w-80 min-w-44 px-4 py-3.5 text-bark-700">
        <span title={application.position} className="line-clamp-2 wrap-anywhere">
          {application.position}
        </span>
        {application.remote && (
          <span className="mt-1 inline-block rounded-full bg-birch-200 px-2 py-0.5 text-xs text-bark-700">
            Remote
          </span>
        )}
        {/* Phones: the Next step column is off to the side, so your step shows here too. */}
        {NEEDS_YOU.includes(application.next_action) && (
          <span className="mt-1.5 block md:hidden">
            <NextStep action={application.next_action} />
          </span>
        )}
      </td>
      <td className="px-4 py-3.5">
        <StatusBadge status={application.status} />
      </td>
      <td className="px-4 py-3.5 text-bark-500">
        <NextStep action={application.next_action} />
      </td>
      <td className="px-4 py-3.5 text-bark-500 tabular-nums">
        {plainDate.format(new Date(application.applied_at))}
      </td>
      <td className="px-4 py-3.5 text-bark-500 tabular-nums">
        {application.last_activity_at
          ? localDate.format(new Date(application.last_activity_at))
          : '—'}
      </td>
    </tr>
  )
}
