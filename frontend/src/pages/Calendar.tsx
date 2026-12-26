import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import DateQuestions from '../components/calendar/DateQuestions'
import EventActions from '../components/calendar/EventActions'
import Icon, { type IconName } from '../components/Icon'
import PageHeader from '../components/PageHeader'
import { CalendarEmpty } from '../components/states/empties'
import PageState from '../components/states/PageState'
import { CalendarSkeleton } from '../components/states/skeletons'
import { useCalendar } from '../hooks/useCalendar'
import { useAnswerCalendar } from '../hooks/useMutations'
import { errorMessage } from '../lib/apiErrors'
import {
  addDays,
  asLocal,
  dateLabel,
  mondayOf,
  momentOf,
  parseDay,
  sameDay,
  timeLabel,
  titleOf,
} from '../lib/calendar'
import { isDemo } from '../mode'
import { SAMPLE_TODAY } from '../sample/data'
import type { CalendarAnswer, CalendarData, CalendarItem, CalendarQuestion } from '../types'

// Each kind of event has its own look, so a week reads at a glance: interviews in honey,
// deadlines in bark, decisions as a honey outline, applications to finish as a bark outline,
// follow-ups dashed (they're optional).
const KIND: Record<CalendarItem['kind'], { icon: IconName; label: string; chip: string }> = {
  INTERVIEW: { icon: 'interview', label: 'Interview', chip: 'bg-honey text-bark' },
  ASSESSMENT: { icon: 'code', label: 'Assessment', chip: 'bg-bark text-birch-50' },
  DECISION: {
    icon: 'flag',
    label: 'Decision',
    chip: 'bg-honey-50 text-honey-800 ring-1 ring-inset ring-honey/50',
  },
  APPLICATION: {
    icon: 'pencil',
    label: 'Application',
    chip: 'bg-white text-bark ring-1 ring-inset ring-bark',
  },
  FOLLOW_UP: {
    icon: 'send',
    label: 'Follow-up',
    chip: 'border border-dashed border-bark-400 bg-white text-bark-700',
  },
}

const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const fullDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
})

/** What is worked out has no id of its own; an application has one of each kind at most. */
const keyOf = (item: CalendarItem) => item.id ?? `${item.kind}-${item.application_id}`

interface EventProps {
  item: CalendarItem
  onRemove: (item: CalendarItem) => void
  busy: boolean
  error: string
}

function EventChip({ item, onRemove, busy, error }: EventProps) {
  const kind = KIND[item.kind]
  return (
    <div className={`rounded-control px-2.5 py-2 text-left ${kind.chip}`}>
      <Link to={`/applications/${item.application_id}`} className="group block rounded-md">
        <span className="flex items-start gap-1.5 text-xs font-semibold tabular-nums opacity-80">
          <Icon name={kind.icon} size={12} className="mt-0.5 shrink-0" />
          {timeLabel(item)}
        </span>
        <span className="mt-0.5 line-clamp-3 text-sm leading-snug font-semibold break-words underline-offset-2 group-hover:underline">
          {titleOf(item)}
        </span>
        <span className="block truncate text-xs opacity-80">{item.company}</span>
      </Link>
      <EventActions item={item} onRemove={onRemove} busy={busy} error={error} />
    </div>
  )
}

export default function Calendar() {
  const calendar = useCalendar()
  // The demo's calendar stands still on the week its samples were written for.
  const today = isDemo() ? parseDay(SAMPLE_TODAY) : addDays(new Date(), 0)
  return (
    <PageState
      isLoading={calendar.isPending}
      error={calendar.data ? null : calendar.error}
      onRetry={() => void calendar.refetch()}
      skeleton={<CalendarSkeleton />}
      what="your calendar"
    >
      {calendar.data && <WeekCalendar today={today} {...calendar.data} />}
    </PageState>
  )
}

function WeekCalendar({ today, events, questions }: { today: Date } & CalendarData) {
  const [weekOffset, setWeekOffset] = useState(0)
  const weekStart = addDays(mondayOf(today), weekOffset * 7)
  const [said, setSaid] = useState('')
  const titleRef = useRef<HTMLHeadingElement>(null)
  const answering = useAnswerCalendar()
  // `isPending` only changes on the next render, too late for a quick second click.
  const sending = useRef(false)
  const failure = answering.isError
    ? errorMessage(answering.error, 'That didn’t save. Try again.')
    : ''

  /** Send an answer; when it worked, say so and move focus off the card that's now gone. */
  const send = async (answer: CalendarAnswer, done: string, show?: Date) => {
    if (sending.current) return
    sending.current = true
    setSaid('')
    try {
      await answering.mutateAsync(answer)
    } catch {
      return // shown from answering.error
    } finally {
      sending.current = false
    }
    setSaid(done)
    if (show) setWeekOffset(weeksFromNow(mondayOf(show)))
    titleRef.current?.focus()
  }

  const answerQuestion = (answer: CalendarAnswer, question: CalendarQuestion) => {
    const name = `${titleOf(question)}, ${question.company}`
    if (answer.action === 'dismiss')
      return void send(
        answer,
        question.current ? `${name}: nothing changed.` : `${name}: not added.`,
      )
    if (question.cancels) return void send(answer, `${name}: removed from your calendar.`)
    const { day = question.day, starts_at } = answer.body
    // A day without a time replaces the time too; an empty answer keeps what the card showed.
    const when = answer.body.day
      ? { day, starts_at: starts_at ?? null }
      : { day, starts_at: asLocal(question).starts_at }
    void send(answer, `${name}: on your calendar for ${dateLabel(when)}.`, momentOf(when))
  }

  const remove = (item: CalendarItem) => {
    if (item.id !== null)
      void send(
        { id: item.id, action: 'dismiss' },
        `${titleOf(item)}, ${item.company}: removed from your calendar.`,
      )
  }
  /** What an event's own "Remove" needs to know: is it going, and did it fail? */
  const removal = (item: CalendarItem) => {
    const mine = item.id !== null && item.id === answering.variables?.id
    return { busy: mine && answering.isPending, error: mine ? failure : '' }
  }

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const weekEnd = addDays(weekStart, 7)

  const sorted = [...events].sort((a, b) => momentOf(a).getTime() - momentOf(b).getTime())
  // Never this week or an earlier one, also when the week above is in the past.
  const nextMonday = addDays(mondayOf(today), 7)
  const laterFrom = weekEnd > nextMonday ? weekEnd : nextMonday
  const later = sorted.filter((item) => momentOf(item) >= laterFrom)
  // Group what's coming by the week it falls in, so "later" reads like the week view does.
  const laterWeeks: { start: Date; items: CalendarItem[] }[] = []
  for (const item of later) {
    const start = mondayOf(momentOf(item))
    const group = laterWeeks.find((week) => sameDay(week.start, start))
    if (group) group.items.push(item)
    else laterWeeks.push({ start, items: [item] })
  }
  const thisMonday = mondayOf(today)
  const weeksFromNow = (start: Date) =>
    Math.round((start.getTime() - thisMonday.getTime()) / (7 * 24 * 60 * 60 * 1000))
  const weekName = (start: Date) => {
    const n = weeksFromNow(start)
    if (n === 1) return 'Next week'
    return `In ${n} weeks`
  }
  const lastDay = days[6] ?? weekStart
  const range = `${monthDay.format(weekStart)} – ${monthDay.format(lastDay)}, ${lastDay.getFullYear()}`

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Your interviews, deadlines, unfinished applications and follow-ups, week by week."
      />

      <DateQuestions
        questions={questions}
        onAnswer={answerQuestion}
        busy={answering.isPending}
        failedId={answering.isError ? answering.variables.id : undefined}
        error={failure}
      />
      <p role="status" className={`text-sm font-medium text-bark-700 ${said ? 'mb-4' : ''}`}>
        {said}
      </p>
      <section
        aria-labelledby="week-title"
        className="rounded-panel border border-birch-200 bg-birch-50 p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2
            ref={titleRef}
            id="week-title"
            tabIndex={-1}
            className="scroll-mt-24 font-display text-2xl font-bold tracking-tight outline-none"
          >
            {range}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              aria-disabled={weekOffset === 0 || undefined}
              className="btn-soft aria-disabled:cursor-default aria-disabled:opacity-50"
            >
              This week
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w - 1)}
              aria-label="Previous week"
              className="btn-soft px-2.5"
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w + 1)}
              aria-label="Next week"
              className="btn-soft px-2.5"
            >
              <Icon name="chevronRight" size={16} />
            </button>
          </div>
        </div>

        <ul
          className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-bark-500"
          aria-label="Legend"
        >
          {Object.values(KIND).map((kind) => (
            <li key={kind.label} className="flex items-center gap-1.5">
              <span aria-hidden className={`h-3 w-3 rounded-[4px] ${kind.chip}`} />
              {kind.label}
            </li>
          ))}
        </ul>

        {events.length === 0 && questions.length === 0 && <CalendarEmpty />}

        {/* The week: seven equal columns on wide screens, one day per row on phones. */}
        <ol className="mt-5 grid gap-2 md:grid-cols-7">
          {days.map((day) => {
            const isToday = sameDay(day, today)
            const past = day < today && !isToday
            const items = sorted.filter((item) => sameDay(momentOf(item), day))
            return (
              <li
                key={day.toISOString()}
                aria-label={fullDay.format(day)}
                className={`flex flex-col rounded-control p-2.5 md:min-h-64 ${
                  isToday ? 'bg-white ring-2 ring-honey' : past ? 'bg-birch/50' : 'bg-birch'
                }`}
              >
                <p className="flex items-baseline gap-2 md:flex-col md:gap-0">
                  <span
                    className={`text-xs font-semibold ${isToday ? 'text-honey-800' : 'text-bark-500'}`}
                  >
                    {isToday ? 'Today' : weekdayShort.format(day)}
                  </span>
                  <span
                    className={`font-display text-2xl font-bold tabular-nums ${past ? 'text-bark-500' : ''}`}
                  >
                    {day.getDate()}
                  </span>
                </p>
                <div className="mt-2 space-y-1.5">
                  {items.map((item) => (
                    <EventChip key={keyOf(item)} item={item} onRemove={remove} {...removal(item)} />
                  ))}
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      {laterWeeks.length > 0 && (
        <section aria-labelledby="later-title" className="mt-8">
          <h2 id="later-title" className="text-lg font-bold tracking-tight">
            Coming up later
          </h2>
          <p className="mt-0.5 text-sm text-bark-500">Everything after the week above, by week.</p>
          <div className="mt-4 space-y-6">
            {laterWeeks.map((week) => {
              const last = addDays(week.start, 6)
              return (
                <section
                  key={week.start.toISOString()}
                  aria-label={`${weekName(week.start)}, ${monthDay.format(week.start)} to ${monthDay.format(last)}`}
                  className="rounded-panel border border-birch-200 bg-birch-50"
                >
                  <header className="flex flex-wrap items-center justify-between gap-2 border-b border-birch-200 px-4 py-3 sm:px-5">
                    <p className="flex items-baseline gap-2">
                      <span className="font-semibold">{weekName(week.start)}</span>
                      <span className="text-sm text-bark-500 tabular-nums">
                        {monthDay.format(week.start)} – {monthDay.format(last)}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setWeekOffset(weeksFromNow(week.start))
                        titleRef.current?.focus({ preventScroll: true })
                        titleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                      className="group inline-flex items-center gap-1 rounded-control text-sm font-medium text-bark-500 transition-colors hover:text-bark"
                    >
                      Show this week
                      <Icon
                        name="arrowRight"
                        size={14}
                        className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                      />
                    </button>
                  </header>
                  <ul className="divide-y divide-birch-200">
                    {week.items.map((item) => {
                      const date = momentOf(item)
                      const kind = KIND[item.kind]
                      return (
                        <li key={keyOf(item)} className="lg:flex lg:items-center">
                          <Link
                            to={`/applications/${item.application_id}`}
                            className="group grid min-w-0 flex-1 grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors duration-150 hover:bg-white sm:grid-cols-[3rem_minmax(0,1fr)_8.5rem_9rem_1rem] sm:px-5"
                          >
                            <span className="row-span-2 text-center sm:row-span-1">
                              <span className="block text-xs font-semibold text-bark-500">
                                {weekdayShort.format(date)}
                              </span>
                              <span className="block font-display text-2xl leading-tight font-bold tabular-nums">
                                {date.getDate()}
                              </span>
                            </span>
                            <span className="min-w-0">
                              <span className="block leading-snug font-semibold sm:truncate">
                                {titleOf(item)}
                              </span>
                              <span className="block truncate text-sm text-bark-500">
                                {item.company}
                              </span>
                            </span>
                            {/* Phones: kind and time share a line under the title. Wider
                                screens: each gets its own column. */}
                            <span className="col-start-2 flex items-center gap-3 sm:contents">
                              <span
                                className={`inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${kind.chip}`}
                              >
                                <Icon name={kind.icon} size={12} />
                                {kind.label}
                              </span>
                              <span className="text-sm text-bark-500 tabular-nums sm:text-right">
                                {timeLabel(item)}
                              </span>
                            </span>
                            <Icon
                              name="chevronRight"
                              size={16}
                              className="hidden text-bark-400 transition-transform duration-200 ease-arrive group-hover:translate-x-0.5 sm:block"
                            />
                          </Link>
                          <EventActions
                            item={item}
                            onRemove={remove}
                            {...removal(item)}
                            className="pb-2 pl-20 text-bark-700 sm:pl-21 lg:w-40 lg:pr-5 lg:pb-0 lg:pl-0"
                          />
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )
            })}
          </div>
        </section>
      )}
    </>
  )
}
