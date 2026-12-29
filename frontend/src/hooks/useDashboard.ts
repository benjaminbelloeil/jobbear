import type { Insight } from '../components/InsightList'
import {
  GHOST_AFTER_DAYS,
  goingQuietFrom,
  insightsFrom,
  MOST_DATES,
  nearlyGhosted,
  needsYouFrom,
} from '../lib/dashboard'
import { comingUp, parseDay } from '../lib/calendar'
import { isDemo } from '../mode'
import {
  SAMPLE_TODAY,
  sampleGoals,
  sampleGoingQuiet,
  sampleInsights,
  sampleNeedsYou,
  type SampleGoal,
} from '../sample/data'
import type { SourceStat, StatsSummary, WeeklyStats } from '../types'
import { useApplications } from './useApplications'
import { useCalendar } from './useCalendar'
import { usePreferences } from './usePreferences'
import { useWeeklyStats } from './useStats'

/*
 * The dashboard's lists. There is no endpoint for them: a real build derives them from
 * applications (lib/dashboard.ts). The demo keeps its hand-written sample lists, which read
 * better than anything derived from 12 fake rows.
 */

/** How many "Needs you" rows the panel shows; the header pill counts them all. */
const NEEDS_YOU_SHOWN = 6
const GOING_QUIET_SHOWN = 5

/** "Needs you": applications whose next step is yours, follow-ups that are due included. */
export function useNeedsYou() {
  const query = useApplications({
    status: ['APPLIED', 'OA', 'INTERVIEWING', 'OFFER'],
    // Filtered by the API: with hundreds of applications, an old one still waiting for you
    // wouldn't be among the 100 most recent.
    needs_you: true,
    // Your own steps get onto the page first, however many follow-ups are due.
    sort: 'own_steps',
    page_size: 100,
  })
  const all = isDemo() ? sampleNeedsYou : needsYouFrom(query.data?.items ?? [], new Date())
  // Only the fields the page reads: spreading the whole result would subscribe the page to
  // every query field and re-render it on each change.
  return {
    items: all.slice(0, NEEDS_YOU_SHOWN),
    // The API's total: the page holds 100 at most.
    count: isDemo() ? all.length : (query.data?.total ?? 0),
    isPending: query.isPending,
    isSuccess: query.isSuccess,
    error: query.error,
    refetch: query.refetch,
  }
}

/** "Going quiet": APPLIED applications nearing the ghosting cut-off. */
export function useGoingQuiet() {
  // Oldest application first, so the quietest ones are in the first (and only) page. Silence
  // is measured from the last activity; the API has no "oldest activity first" sort, so with
  // more than 100 APPLIED rows a recently-applied but long-silent one could be missed.
  const query = useApplications({ status: ['APPLIED'], sort: 'applied_at', page_size: 100 })
  const preferences = usePreferences()
  // Everything first, then the top of it: Settings previews the cut-off against all of them.
  const quiet = isDemo()
    ? sampleGoingQuiet
    : goingQuietFrom(query.data?.items ?? [], new Date(), Infinity)
  const ghostAfterDays = preferences.data?.ghosted_after_days ?? GHOST_AFTER_DAYS
  return {
    isPending: query.isPending,
    error: query.error,
    refetch: query.refetch,
    /** Halfway to the cut-off or further: what the dashboard shows. */
    items: nearlyGhosted(quiet, ghostAfterDays).slice(0, GOING_QUIET_SHOWN),
    /** The longest silences, however short: Settings measures them against its sliders. */
    quietest: quiet.slice(0, GOING_QUIET_SHOWN),
    /** Days of silence for every application still waiting, longest first. */
    daysQuiet: quiet.map((item) => item.daysQuiet),
    ghostAfterDays,
  }
}

/** "Coming up": the next dates after today. The page shows as many as fit (comingUpSpot). */
export function useComingUp() {
  const query = useCalendar()
  // The demo's calendar stands still on the week its samples were written for.
  const today = isDemo() ? parseDay(SAMPLE_TODAY) : new Date()
  return {
    items: query.data && comingUp(query.data.events, today, MOST_DATES),
    isPending: query.isPending,
    error: query.error,
    refetch: query.refetch,
  }
}

/** "What's working": sentences built from the stats the page already loaded. */
export function useInsights(
  summary: StatsSummary | undefined,
  sources: SourceStat[] | undefined,
  weekly: WeeklyStats | undefined,
): Insight[] {
  if (isDemo()) return sampleInsights
  if (!summary || !sources) return []
  return insightsFrom(summary, sources, weekly)
}

/**
 * This week's goals in the sidebar. The backend only knows the applications goal
 * (`WEEKLY_GOAL`, through GET /stats/weekly); follow-up and referral goals have no storage
 * yet, so a real build shows just the one it can count. The demo shows all three.
 */
export function useWeeklyGoals(): SampleGoal[] {
  const weekly = useWeeklyStats()
  if (isDemo()) return sampleGoals
  const thisWeek = weekly.data?.weeks.at(-1)
  if (!weekly.data || !thisWeek) return []
  return [
    {
      id: 'applications',
      label: 'Applications',
      done: thisWeek.applications,
      target: weekly.data.goal,
    },
  ]
}
