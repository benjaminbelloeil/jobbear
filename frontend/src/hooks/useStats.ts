import { useQuery } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { demoApi } from '../sample/demoApi'
import type { SourceStat, StatsSummary, WeeklyStats } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /stats/summary: totals, rates (0–1) and the count per status. */
export function useStatsSummary() {
  return useQuery({
    queryKey: queryKeys.stats.summary(),
    ...fromApiOrDemo(
      (signal) => api.get<StatsSummary>('/stats/summary', { signal }),
      () => demoApi.summary(),
    ),
  })
}

/** GET /stats/weekly: applications per ISO week against the weekly goal, oldest first. */
export function useWeeklyStats(weeks = 12) {
  return useQuery({
    queryKey: queryKeys.stats.weekly(weeks),
    ...fromApiOrDemo(
      (signal) => api.get<WeeklyStats>('/stats/weekly', { query: { weeks }, signal }),
      () => demoApi.weekly(),
    ),
  })
}

/** GET /stats/sources: one row per source (all five, even empty ones). */
export function useSourceStats() {
  return useQuery({
    queryKey: queryKeys.stats.sources(),
    ...fromApiOrDemo(
      (signal) => api.get<SourceStat[]>('/stats/sources', { signal }),
      () => demoApi.sources(),
    ),
  })
}
