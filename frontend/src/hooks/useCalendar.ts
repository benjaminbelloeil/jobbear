import { useQuery } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { demoApi } from '../sample/demoApi'
import type { CalendarData } from '../types'
import { fromApiOrDemo } from './demoQuery'

/**
 * GET /calendar: interviews, deadlines and follow-ups, and the dates to check.
 *
 * Almost everything moves the calendar (a new email, a status change, the follow-up setting),
 * and only the Calendar page and the dashboard show it. So instead of every one of those
 * refreshing it, they read it again each time they open or get the focus back.
 */
export function useCalendar() {
  return useQuery({
    queryKey: queryKeys.calendar.all,
    ...fromApiOrDemo(
      (signal) => api.get<CalendarData>('/calendar', { signal }),
      () => demoApi.calendar(),
    ),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  })
}
