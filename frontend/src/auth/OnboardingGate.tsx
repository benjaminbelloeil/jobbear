import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'

import { RouteLoading } from '../components/LoadingScreen'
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
  if (onboarding.isPending) return <RouteLoading />
  if (onboarding.data && onboarding.data.completed_at === null) {
    return <Navigate to="/welcome" replace />
  }
  return children
}
