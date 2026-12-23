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
 * and only the Calendar page shows it. So instead of every one of those refreshing it, the page
 * reads it again each time it opens or gets the focus back.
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
