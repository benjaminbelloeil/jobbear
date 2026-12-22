import { useQuery } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { demoApi } from '../sample/demoApi'
import type { EmailActivity } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /emails/activity: what JobBear did with the last 30 days of your email. */
export function useEmailActivity() {
  return useQuery({
    queryKey: queryKeys.emails.activity(),
    ...fromApiOrDemo(
      (signal) => api.get<EmailActivity>('/emails/activity', { signal }),
      () => demoApi.emailActivity(),
    ),
  })
}
