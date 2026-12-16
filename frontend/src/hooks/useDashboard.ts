import type { Insight } from '../components/InsightList'
import { GHOST_AFTER_DAYS, goingQuietFrom, insightsFrom, needsYouFrom } from '../lib/dashboard'
import { isDemo } from '../mode'
import {
  SAMPLE_GHOST_AFTER_DAYS,
  sampleGoals,
  sampleGoingQuiet,
  sampleInsights,
  sampleNeedsYou,
  type SampleGoal,
} from '../sample/data'
import type { SourceStat, StatsSummary, WeeklyStats } from '../types'
import { useApplications } from './useApplications'
import { useWeeklyStats } from './useStats'

/*
 * The dashboard's lists. There is no endpoint for them: a real build derives them from
 * applications (lib/dashboard.ts). The demo keeps its hand-written sample lists, which read
 * better than anything derived from 12 fake rows.
 */

/** "Needs you": applications whose next step is yours. */
export function useNeedsYou() {
  const query = useApplications({
    status: ['APPLIED', 'OA', 'INTERVIEWING', 'OFFER'],
    sort: '-last_activity_at',
    page_size: 100,
  })
  const items = isDemo() ? sampleNeedsYou : needsYouFrom(query.data?.items ?? [], new Date())
  return { ...query, items }
}

/** "Going quiet": APPLIED applications nearing the ghosting cut-off. */
export function useGoingQuiet() {
  // Oldest first, so the quietest ones are in the first (and only) page.
  const query = useApplications({ status: ['APPLIED'], sort: 'applied_at', page_size: 100 })
  const items = isDemo() ? sampleGoingQuiet : goingQuietFrom(query.data?.items ?? [], new Date())
  return {
    ...query,
    items,
    ghostAfterDays: isDemo() ? SAMPLE_GHOST_AFTER_DAYS : GHOST_AFTER_DAYS,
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
