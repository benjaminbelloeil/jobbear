import type { CalendarItem, CalendarQuestion } from '../types'

/*
 * Dates on the calendar, in the browser's own time zone.
 *
 * The API sends an exact moment (`starts_at`, UTC) when it knows one, and then the day is the
 * one that moment falls on here: 1 AM in Zürich is the evening before in New York. A day on its
 * own ("due January 8") is just that day, everywhere.
 */

type When = Pick<CalendarItem, 'day' | 'starts_at'>

/** "2026-10-06" as local midnight (`new Date(day)` would read it as UTC). */
export function parseDay(day: string): Date {
  const [y = 1970, m = 1, d = 1] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
export const mondayOf = (date: Date) => addDays(date, -((date.getDay() + 6) % 7))

/** The moment something happens, or the start of its day when it has no time. */
export const momentOf = (item: When) =>
  item.starts_at ? new Date(item.starts_at) : parseDay(item.day)

const pad = (n: number) => String(n).padStart(2, '0')
/** "2026-10-06", what a date field holds. */
export const toDay = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
/** "14:00", what a time field holds. */
export const toTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`

/** What comes after today, soonest first. Today itself is in "Needs you". */
export const comingUp = (items: CalendarItem[], today: Date, limit: number) =>
  items
    .filter((item) => momentOf(item) >= addDays(today, 1))
    .sort((a, b) => momentOf(a).getTime() - momentOf(b).getTime())
    .slice(0, limit)

/** A day and a time picked here, as the exact moment the API stores. */
export function toMoment(day: string, time: string): string {
  const date = parseDay(day)
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  date.setHours(hours, minutes)
  return date.toISOString()
}

const timeOfDay = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dayAndDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

const isDeadline = (kind: CalendarItem['kind']) =>
  kind === 'ASSESSMENT' || kind === 'DECISION' || kind === 'APPLICATION'

/** "2:00 – 2:45 PM", "By 11:59 PM" (a deadline), or what a day without a time means. */
export function timeLabel(item: When & Pick<CalendarItem, 'id' | 'kind' | 'ends_at'>): string {
  if (!item.starts_at) {
    // Worked out, not from an email: there is no deadline to name.
    if (item.id === null) return item.kind === 'APPLICATION' ? 'Still to do' : 'Any time'
    return isDeadline(item.kind) ? 'Due this day' : 'Time not given'
  }
  const start = new Date(item.starts_at)
  if (isDeadline(item.kind)) return `By ${timeOfDay.format(start)}`
  return item.ends_at
    ? timeOfDay.formatRange(start, new Date(item.ends_at))
    : timeOfDay.format(start)
}

/** "Tue, Oct 6", the day it falls on here. */
export const dayLabel = (item: When) => dayAndDate.format(momentOf(item))

/** "Tue, Oct 6, 2:00 PM": one line for a sentence. */
export function dateLabel(item: When): string {
  const day = dayLabel(item)
  return item.starts_at ? `${day}, ${timeOfDay.format(momentOf(item))}` : day
}

const TITLES: Record<CalendarItem['kind'], string> = {
  INTERVIEW: 'Interview',
  ASSESSMENT: 'Online assessment due',
  DECISION: 'Offer deadline',
  APPLICATION: 'Finish application',
  FOLLOW_UP: 'Follow up',
}

export const titleOf = (item: Pick<CalendarItem, 'kind' | 'title'>) =>
  item.title || TITLES[item.kind]

/**
 * A question with its time read as the user's own, when the email gave no time zone. That is
 * what "yes" will save, so it is also what the card shows.
 */
export function asLocal(question: CalendarQuestion): CalendarQuestion {
  if (question.starts_at || !question.local_time) return question
  return { ...question, starts_at: toMoment(question.day, question.local_time) }
}
