import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { OnboardingStatus, Preferences, PreferencesUpdate } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /preferences: the weekly goal in effect and whether setup is done. */
export function usePreferences() {
  return useQuery({
    queryKey: queryKeys.preferences.read(),
    ...fromApiOrDemo(
      (signal) => api.get<Preferences>('/preferences', { signal }),
      () => demoApi.preferences(),
    ),
  })
}

/**
 * GET /onboarding: the setup checklist. Each item is worked out on the server from real
 * state (an email arrived, applications exist), so it ticks itself; nothing here can
 * mark an item done by hand.
 */
export function useOnboarding() {
  return useQuery({
    queryKey: queryKeys.preferences.onboarding(),
    ...fromApiOrDemo(
      (signal) => api.get<OnboardingStatus>('/onboarding', { signal }),
      () => demoApi.onboarding(),
    ),
  })
}

/** PATCH /preferences. Refreshes the checklist and the weekly chart (its goal line). */
export function useUpdatePreferences() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: isDemo()
      ? (body: PreferencesUpdate) => Promise.resolve().then(() => demoApi.updatePreferences(body))
      : (body: PreferencesUpdate) => api.patch<Preferences>('/preferences', body),
    onSuccess: (saved) => {
      // Write the answer into the cache now, not only after the refetch: "Finish setup"
      // navigates straight to the dashboard, and its OnboardingGate must already see
      // completed_at, or it would bounce back to /welcome on the stale cached null.
      queryClient.setQueryData(queryKeys.preferences.read(), saved)
      queryClient.setQueryData<OnboardingStatus>(queryKeys.preferences.onboarding(), (old) =>
        old ? { ...old, completed_at: saved.onboarding_completed_at } : old,
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.preferences.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats.all })
      // When to follow up decides which applications need you.
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
      // A new confidence changes which emails wait in the Inbox.
      void queryClient.invalidateQueries({ queryKey: queryKeys.emails.all })
    },
  })
}

/**
 * Tell the server which time zone this browser is in, when it doesn't know or it changed.
 * A forwarded email says "Sent: 2:41 PM" with no zone, so only this can place it.
 * It happens in the background: if it fails, the next visit tries again.
 */
export function useTimeZoneSync() {
  const queryClient = useQueryClient()
  const saved = usePreferences().data?.time_zone
  useEffect(() => {
    const here = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (isDemo() || saved === undefined || !here || saved === here) return
    api.patch<Preferences>('/preferences', { time_zone: here }).then(
      (preferences) => {
        queryClient.setQueryData(queryKeys.preferences.read(), preferences)
        // Which day it is for the user decides which follow-ups are due.
        void queryClient.invalidateQueries({ queryKey: queryKeys.applications.lists() })
        void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all })
      },
      () => undefined,
    )
  }, [saved, queryClient])
}
