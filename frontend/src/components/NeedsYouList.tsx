import { Link } from 'react-router-dom'

import { groupsOf, isToday } from '../lib/needsYouGroups'
import Icon, { type IconName } from './Icon'

export interface NeedsYouItem {
  id: number
  applicationId: number
  action: string
  who: string
  what: string
  when: string
  tone: 'honey' | 'pine' | 'heather' | 'berry' | 'bark'
  /** Days since the step became yours. Decides the group: this week, or earlier. */
  daysWaiting?: number
  /** A follow-up: the row opens the application with the email ready to write. */
  writeEmail?: boolean
}

// Each tone is a kind of task, shown by its icon: honey = a scheduled interview,
// heather = an assessment, pine = a decision, berry = an application to finish, bark = a nudge you send.
const TONE_ICON: Record<NeedsYouItem['tone'], IconName> = {
  honey: 'calendar',
  heather: 'code',
  pine: 'flag',
  berry: 'pencil',
  bark: 'send',
}

function Row({ item, index }: { item: NeedsYouItem; index: number }) {
  const today = isToday(item)
  const pill = today ? 'bg-honey text-bark' : 'bg-birch-200/70 text-bark-700'
  return (
    <li style={{ '--i': index } as React.CSSProperties}>
      <Link
        to={`/applications/${item.applicationId}${item.writeEmail ? '#write' : ''}`}
        className={`group flex items-center gap-3.5 rounded-control px-2 py-2.5 transition-colors duration-150 ${
          today ? 'hover:bg-honey-50' : 'hover:bg-white'
        }`}
      >
        <span
          className={`icon-tile transition-transform duration-200 ease-arrive group-hover:scale-105 ${
            today ? 'bg-honey text-bark ring-honey-600/40' : ''
          }`}
        >
          <Icon name={TONE_ICON[item.tone]} size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{item.action}</span>
          <span className="block truncate text-sm text-bark-500">
            {/* Shown as given: `what` is either a phrase its producer already writes in
                lowercase ("no reply in 9 days") or a position title, which must keep its case. */}
            {item.who}, {item.what}
          </span>
          {/* Small screens: the date sits under the text instead of beside it. */}
          <span
            className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium tabular-nums sm:hidden ${pill}`}
          >
            {item.when}
          </span>
        </span>
        <span
          className={`hidden rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap tabular-nums sm:inline-block ${pill}`}
        >
          {item.when}
        </span>
        <Icon
          name="chevronRight"
          size={16}
          className="text-bark-400 transition-transform duration-200 ease-arrive group-hover:translate-x-1 group-hover:text-bark"
        />
      </Link>
    </li>
  )
}

/**
 * The short list of things to do next. Your own steps come first: anything due today in its own
 * honey block, then the rest, most recent first, split into "This week" and "Earlier".
 * Follow-ups go last, although they are for today: a nudge can wait, an interview can't.
 */
export default function NeedsYouList({
  items,
  canSend = false,
}: {
  items: NeedsYouItem[]
  /** This server can send email: the follow-ups get a link to send them together. */
  canSend?: boolean
}) {
  const { today, thisWeek, earlier, followUps } = groupsOf(items)

  return (
    <div className="space-y-4">
      {today.length > 0 && (
        <section
          aria-labelledby="needs-today"
          className="rounded-control bg-honey-50/70 p-2 ring-1 ring-honey/40 ring-inset"
        >
          <h3
            id="needs-today"
            className="flex items-center gap-2 px-2 pt-1 pb-1 text-xs font-semibold text-honey-800"
          >
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-honey-600" />
            Today
          </h3>
          <ol className="list-in space-y-1">
            {today.map((item, index) => (
              <Row key={item.id} item={item} index={index} />
            ))}
          </ol>
        </section>
      )}
      {thisWeek.length > 0 && (
        <section aria-labelledby="needs-week">
          <h3 id="needs-week" className="px-0 text-xs font-semibold text-bark-500">
            This week
          </h3>
          <ol className="list-in -mx-2 mt-1 space-y-1">
            {thisWeek.map((item, index) => (
              <Row key={item.id} item={item} index={today.length + index} />
            ))}
          </ol>
        </section>
      )}
      {earlier.length > 0 && (
        <section aria-labelledby="needs-earlier">
          <h3 id="needs-earlier" className="px-0 text-xs font-semibold text-bark-500">
            Earlier
          </h3>
          <ol className="list-in -mx-2 mt-1 space-y-1">
            {earlier.map((item, index) => (
              <Row key={item.id} item={item} index={today.length + thisWeek.length + index} />
            ))}
          </ol>
        </section>
      )}
      {followUps.length > 0 && (
        <section aria-labelledby="needs-follow-up">
          <div className="flex items-center justify-between gap-3">
            <h3 id="needs-follow-up" className="px-0 text-xs font-semibold text-bark-500">
              Follow-ups
            </h3>
            {canSend && (
              <Link
                to="/follow-ups"
                className="text-sm font-medium underline underline-offset-4 hover:text-honey-800"
              >
                Review and send all
              </Link>
            )}
          </div>
          <ol className="list-in -mx-2 mt-1 space-y-1">
            {followUps.map((item, index) => (
              <Row key={item.id} item={item} index={items.length - followUps.length + index} />
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}
