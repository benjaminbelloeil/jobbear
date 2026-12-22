import type { StatsSummary, WeeklyStat } from '../types'

/** Below this many applications, a reply rate is mostly luck. */
export const MIN_FOR_PROJECTION = 10

/** The weekly numbers against `goal`. The last week is the current one and isn't over. */
export function goalProgress(weeks: WeeklyStat[], goal: number) {
  const thisWeek = weeks.at(-1)?.applications ?? 0
  // Weeks before the first application are from before the search, not missed goals.
  const started = weeks.findIndex((week) => week.applications > 0)
  const finished = started === -1 ? [] : weeks.slice(started, -1).map((week) => week.applications)

  // This week joins the streak once it's met, and doesn't break it while it isn't.
  let streak = thisWeek >= goal ? 1 : 0
  for (const count of [...finished].reverse()) {
    if (count < goal) break
    streak += 1
  }
  const sum = finished.reduce((total, count) => total + count, 0)
  return {
    thisWeek,
    finished: finished.length,
    met: finished.filter((count) => count >= goal).length,
    streak,
    average: finished.length ? Math.round(sum / finished.length) : 0,
    best: Math.max(0, ...finished),
  }
}

/** Four weeks at `goal`, at the user's own rates. null until there's enough to go on. */
export function projectGoal(summary: StatsSummary, goal: number) {
  if (summary.total < MIN_FOR_PROJECTION) return null
  const applications = goal * 4
  return {
    applications,
    replies: Math.round(applications * summary.response_rate),
    interviews: Math.round(applications * summary.interview_rate),
  }
}
