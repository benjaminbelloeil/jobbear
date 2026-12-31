import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { RouteLoading } from '../components/LoadingScreen'
import { DashboardSkeleton } from '../components/states/skeletons'
import { useOnboarding } from '../hooks/usePreferences'

/**
 * Sends a user who hasn't finished (or skipped) setup to /welcome.
 *
 * It wraps only the dashboard, where you land after logging in, not every page: setup
 * links out to other pages ("Add an application"), and those must not bounce back here.
 *
 * If the check itself fails, the page shows anyway: a broken onboarding endpoint must
 * never lock someone out of their data.
 */
export default function OnboardingGate({ children }: { children: ReactNode }) {
  const onboarding = useOnboarding()
  // The router's name for the page the tab opened on. Only there is the full-page loading screen
  // already up; coming from another page, it would cover the whole app again.
  const firstPage = useLocation().key === 'default'
  if (onboarding.isPending) return firstPage ? <RouteLoading /> : <DashboardSkeleton />
  if (onboarding.data && onboarding.data.completed_at === null) {
    return <Navigate to="/welcome" replace />
  }
  return children
}
