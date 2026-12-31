/*
 * Turns API responses into what the dashboard panels draw. Plain functions (no React, no
 * fetching), so each rule can be tested on its own in dashboard.test.ts.
 */
import type { StatusCount } from '../components/charts/StatusBreakdown'
import type { Insight } from '../components/InsightList'
import type { Metric } from '../components/MetricStrip'
import type { NeedsYouItem } from '../components/NeedsYouList'
import type { QuietItem } from '../components/GoingQuietList'
import { NEXT_ACTION_LABELS } from '../components/statusStyles'
import type { Application, NextAction, SourceStat, StatsSummary, WeeklyStats } from '../types'
import { APPLICATION_STATUSES } from '../types'
import { countOf, MIN_TO_COMPARE } from './evidence'
import { CHANNEL_IN_TEXT, compareChannels } from './report'

/**
 * Days before the ghosting job marks an APPLIED application GHOSTED. The backend reads it from
 * `GHOSTED_AFTER_DAYS` (default 21) but no endpoint exposes it yet, so the dashboard assumes
 * the default.
 */
export const GHOST_AFTER_DAYS = 21

const DAY_MS = 86_400_000
const percent = (rate: number) => `${Math.round(rate * 100)}%`

/**
 * Read an API date. A plain "YYYY-MM-DD" (Python `date`) is a calendar day, so it becomes
 * local midnight; `new Date("2026-12-01")` would read it as UTC midnight, which is the
 * previous evening anywhere west of London.
 */
export function parseApiDate(value: string): Date {
  return value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value)
}

/** Whole days between a date or timestamp and now (never negative). */
export function daysSince(value: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - parseApiDate(value).getTime()) / DAY_MS))
}

/** The five numbers across the top. Rates come from the API as 0–1. */
export function toMetrics(summary: StatsSummary, weekly?: WeeklyStats): Metric[] {
  const { total } = summary
  const thisWeek = weekly?.weeks.at(-1)?.applications
  const avg = summary.avg_days_to_first_response
  return [
    {
      label: 'Response rate',
      value: percent(summary.response_rate),
      hint: `${countOf(summary.response_rate, total)} of ${total} heard back`,
    },
    {
      label: 'Applications',
      value: total,
      hint: thisWeek === undefined ? undefined : `+${thisWeek} this week`,
    },
    {
      label: 'Reached an OA',
      value: percent(summary.oa_rate),
      hint: `${countOf(summary.oa_rate, total)} of ${total}`,
    },
    {
      label: 'Reached interview',
      value: percent(summary.interview_rate),
      hint: `${countOf(summary.interview_rate, total)} of ${total}`,
    },
    {
      label: 'Days to first reply',
      value: avg === null ? '—' : avg.toFixed(1),
      hint: avg === null ? 'No replies yet' : 'on average',
    },
  ]
}

/** by_status as chart rows, in pipeline order, leaving out statuses nobody is in. */
export function toStatusCounts(summary: StatsSummary): StatusCount[] {
  return APPLICATION_STATUSES.map((status) => ({
    status,
    count: summary.by_status[status] ?? 0,
  })).filter((row) => row.count > 0)
}

// What each next step looks like in "Needs you", most pressing first.
const NEEDS_YOU: Partial<Record<NextAction, { rank: number; tone: NeedsYouItem['tone'] }>> = {
  DECIDE: { rank: 0, tone: 'pine' },
  PREPARE_INTERVIEW: { rank: 1, tone: 'honey' },
  FINISH_APPLICATION: { rank: 2, tone: 'berry' },
  PREPARE_OA: { rank: 3, tone: 'heather' },
  FOLLOW_UP: { rank: 4, tone: 'bark' },
  SEND_EMAIL: { rank: 5, tone: 'bark' },
}

const shortDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

/** Midnights between a date or timestamp and now: yesterday evening is one day ago. */
function nightsSince(value: string, now: Date): number {
  const then = parseApiDate(value)
  const midnight = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.max(0, Math.round((midnight(now) - midnight(then)) / DAY_MS))
}

/** "no reply in 9 days", or how long ago you last wrote, if that was after their last news. */
export function silence(app: Application, now: Date): string {
  const days = (n: number) => (n === 1 ? '1 day' : `${n} days`)
  const lastNews = app.last_activity_at ?? app.applied_at
  const wrote = app.followed_up_at
  return wrote && parseApiDate(wrote) > parseApiDate(lastNews)
    ? `no reply since you wrote ${days(nightsSince(wrote, now))} ago`
    : `no reply in ${days(nightsSince(lastNews, now))}`
}

/**
 * "Needs you", from what GET /applications?needs_you=true returned. The API decides which
 * follow-ups are due (services/follow_ups.py), so an application here that is only waiting is one
 * of them. Those are for today.
 *
 * Your own steps come first, most recent on top, then the follow-ups: there can be many, and a
 * nudge can wait a day, an interview can't.
 */
export function needsYouFrom(apps: Application[], now: Date): NeedsYouItem[] {
  const rows: { item: NeedsYouItem; rank: number; quiet: number; followUp: boolean }[] = []
  for (const app of apps) {
    const action = app.next_action === 'WAITING' ? 'FOLLOW_UP' : app.next_action
    const meta = NEEDS_YOU[action]
    if (!meta) continue
    const followUp = action === 'FOLLOW_UP'
    const lastMove = app.last_activity_at ?? app.applied_at
    const quiet = daysSince(lastMove, now)
    rows.push({
      rank: meta.rank,
      quiet,
      followUp,
      item: {
        id: app.id,
        applicationId: app.id,
        action: NEXT_ACTION_LABELS[action],
        who: app.company?.name ?? 'Unknown company',
        what: followUp ? silence(app, now) : app.position,
        when:
          followUp || quiet === 0 ? 'Today' : `Since ${shortDate.format(parseApiDate(lastMove))}`,
        tone: meta.tone,
        daysWaiting: followUp ? 0 : quiet,
        writeEmail: followUp,
      },
    })
  }
  // The kind of step only breaks ties (a decision before an interview before an OA on the same
  // day). Months-old items stay visible but sink, and NeedsYouList files them under "Earlier".
  return rows
    .sort((a, b) => Number(a.followUp) - Number(b.followUp) || a.quiet - b.quiet || a.rank - b.rank)
    .map((row) => row.item)
}

/**
 * Applications still in APPLIED, longest silence first. Silence is counted the
 * way the ghosting job counts it: from the last activity, or the application date if none.
 */
export function goingQuietFrom(apps: Application[], now: Date, limit = 5): QuietItem[] {
  return apps
    .filter((app) => app.status === 'APPLIED')
    .map((app) => ({
      applicationId: app.id,
      company: app.company?.name ?? 'Unknown company',
      position: app.position,
      daysQuiet: daysSince(app.last_activity_at ?? app.applied_at, now),
    }))
    .sort((a, b) => b.daysQuiet - a.daysQuiet)
    .slice(0, limit)
}

/*
 * How tall the cards on "Today" are on a wide screen, in pixels: the frame and title, then the
 * rows. Close is enough, because the last card in the shorter column stretches over what is left.
 */
const COLUMN_GAP = 24
const needsYouHeight = (groups: number[]) =>
  groups.length === 0 ? 190 : 103 + groups.reduce((sum, rows) => sum + 32 + rows * 67, 0)
const goingQuietHeight = (rows: number) => (rows === 0 ? 224 : 133 + rows * 57)
const comingUpHeight = (rows: number) => (rows === 0 ? 170 : 107 + rows * 61)

const FEWEST_DATES = 2
const DATES_ACROSS = 4
/** The most dates "Coming up" ever shows. */
export const MOST_DATES = 7

export interface ComingUpSpot {
  /** Under a column, across both, or instead of a "Going quiet" card with nothing in it. */
  spot: 'left' | 'right' | 'below' | 'instead'
  /** How many dates fit there. */
  rows: number
}

/**
 * Where "Coming up" goes and how many dates it shows, so that both columns end at about the same
 * height and no empty space is left under one of them.
 *
 * @param needsYou how many rows each group in "Needs you" has
 * @param dates how many dates there are to show
 */
export function comingUpSpot(needsYou: number[], goingQuiet: number, dates: number): ComingUpSpot {
  const left = needsYouHeight(needsYou)
  const right = goingQuietHeight(goingQuiet)
  const options: (ComingUpSpot & { uneven: number })[] = []

  const most = Math.min(MOST_DATES, dates)
  for (let rows = Math.min(FEWEST_DATES, dates); rows <= most; rows++) {
    const height = comingUpHeight(rows)
    if (goingQuiet === 0 && needsYou.length > 0) {
      options.push({ spot: 'instead', rows, uneven: Math.abs(left - height) })
    }
    options.push({
      spot: left > right ? 'right' : 'left',
      rows,
      uneven: Math.abs(Math.abs(left - right) - COLUMN_GAP - height),
    })
  }
  options.push({
    spot: 'below',
    rows: Math.min(DATES_ACROSS, dates),
    uneven: Math.abs(left - right),
  })

  // The first of equals wins, so the order above is also the order of preference.
  const { spot, rows } = options.reduce((best, option) =>
    option.uneven < best.uneven ? option : best,
  )
  return { spot, rows }
}

/**
 * The ones worth a look: at least halfway to being marked ghosted. Before that an application
 * isn't going quiet, it is just new.
 */
export const quietFromDay = (ghostAfterDays: number) => Math.ceil(ghostAfterDays / 2)

export const nearlyGhosted = (items: QuietItem[], ghostAfterDays: number) =>
  items.filter((item) => item.daysQuiet >= quietFromDay(ghostAfterDays))

/**
 * Up to three plain sentences about what works, built only from the numbers the API returns.
 * Channels say "too early" until there is enough data; the others are skipped without it.
 */
export function insightsFrom(
  summary: StatsSummary,
  sources: SourceStat[],
  weekly?: WeeklyStats,
): Insight[] {
  const insights: Insight[] = []

  // 1. Best channel against the weakest one, only as sure as the numbers allow (evidence.ts).
  const channels = compareChannels(sources)
  if (channels.verdict === 'too_early') {
    insights.push({
      id: 'sources',
      headline: 'Too early to tell which channel works best.',
      detail: `That needs two channels with ${MIN_TO_COMPARE} applications each. With fewer, a gap is mostly luck.`,
    })
  } else {
    const { best, worst, verdict } = channels
    const bestName = CHANNEL_IN_TEXT[best.source]
    const worstName = CHANNEL_IN_TEXT[worst.source]
    insights.push({
      id: 'sources',
      headline:
        verdict === 'clear'
          ? `You hear back more from ${bestName} than from ${worstName}.`
          : 'No channel is a clear winner yet.',
      detail: `${countOf(best.response_rate, best.applications)} of ${best.applications} replied through ${bestName}, ${countOf(worst.response_rate, worst.applications)} of ${worst.applications} through ${worstName}.`,
    })
  }

  // 2. How often the weekly goal was met.
  if (weekly && weekly.weeks.length > 0 && weekly.goal > 0) {
    const met = weekly.weeks.filter((week) => week.applications >= week.goal).length
    insights.push({
      id: 'goal',
      headline: `You hit your goal of ${weekly.goal} in ${met} of the last ${weekly.weeks.length} weeks.`,
      detail: `${weekly.weeks.reduce((sum, week) => sum + week.applications, 0)} applications in that time.`,
    })
  }

  // 3. How long replies take.
  if (summary.avg_days_to_first_response !== null) {
    insights.push({
      id: 'speed',
      headline: `Replies take ${summary.avg_days_to_first_response.toFixed(1)} days on average.`,
      detail: 'Counted from the day you applied to the first answer, rejections included.',
    })
  }

  return insights
}
