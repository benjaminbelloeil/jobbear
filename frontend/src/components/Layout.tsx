import { useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import { isDemo } from '../mode'
import { useWeeklyGoals } from '../hooks/useDashboard'
import { useThisBrowser } from '../hooks/useExtension'
import { useTimeZoneSync } from '../hooks/usePreferences'
import { useReviewQueue } from '../hooks/useReviewQueue'
import { useScrollToTop } from '../hooks/useScrollToTop'
import useSidebarCollapsed from '../hooks/useSidebarCollapsed'
import { prefetchPages } from '../pages/lazyPages'
import AccessBanner from './AccessBanner'
import {
  ApplicationDetailSkeleton,
  ApplicationsSkeleton,
  CalendarSkeleton,
  DashboardSkeleton,
  ExtensionSkeleton,
  FollowUpsSkeleton,
  InboxSkeleton,
  NewApplicationSkeleton,
  ReportSkeleton,
  ResumesSkeleton,
  SettingsSkeleton,
  type SettingsTab,
} from './states/skeletons'
import RenewalToast from './RenewalToast'
import Sidebar, { RAIL_PADDING } from './Sidebar'

export default function Layout() {
  const location = useLocation()
  const [collapsed, toggleCollapsed] = useSidebarCollapsed()
  const queryClient = useQueryClient()

  // Once the first page is up, quietly load the others so tab switches are instant.
  useEffect(() => prefetchPages(), [])
  useScrollToTop()
  useTimeZoneSync()
  // Connects the browser extension by itself, right after it is installed.
  useThisBrowser()

  // Dropping the token is the whole logout: the route guard (RequireAuth) sees it go and
  // sends you to /login, the same path a 401 takes, and signing in again brings you back to
  // this page. Clearing the query cache means the next session never sees this one's data.
  const handleLogout = () => {
    tokenStorage.clear()
    queryClient.clear()
  }

  // The badge shares the Inbox page's query (same key), so it's one request for both.
  const reviewQueue = useReviewQueue()
  const waiting = reviewQueue.data?.length
  const items = [
    { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' as const },
    { to: '/applications', label: 'Applications', icon: 'applications' as const },
    { to: '/calendar', label: 'Calendar', icon: 'calendar' as const, mobileTopBar: true },
    {
      to: '/follow-ups',
      label: 'Follow-ups',
      icon: 'send' as const,
      mobileTopBar: true,
    },
    { to: '/resumes', label: 'Resumes', icon: 'resume' as const },
    { to: '/inbox', label: 'Inbox', icon: 'inbox' as const, count: waiting },
    {
      to: '/extension',
      label: 'Browser extension',
      icon: 'extension' as const,
      footer: true,
      desktopOnly: true,
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: 'settings' as const,
      mobileTopBar: true,
      footer: true,
    },
  ]

  const goals = useWeeklyGoals()

  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-control focus:bg-honey focus:px-4 focus:py-2 focus:text-bark"
      >
        Skip to content
      </a>
      <Sidebar
        items={items}
        // The demo has no session, so no log out button.
        onLogout={isDemo() ? undefined : handleLogout}
        goals={goals}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
      />
      <main
        id="main"
        // So the focus can be put here, when what had it is gone.
        tabIndex={-1}
        className={`outline-hidden transition-[padding] duration-300 ease-arrive motion-reduce:transition-none ${
          collapsed ? RAIL_PADDING : 'lg:pl-60'
        }`}
      >
        {/* Keyed by route so each view arrives with a short fade (continuity, not choreography). */}
        <div
          key={location.pathname}
          className="view-in px-4 pt-6 pb-32 sm:px-8 lg:px-10 lg:pt-10 lg:pb-16"
        >
          <AccessBanner />
          {/* Page code loads here; until it arrives, that page's skeleton holds its place. */}
          <Suspense
            fallback={<RouteSkeleton pathname={location.pathname} search={location.search} />}
          >
            {/* Development only: add ?skeleton to any app URL to see that page's skeleton in
                place, at the same size as the page, to check the two still line up. */}
            {import.meta.env.DEV && new URLSearchParams(location.search).has('skeleton') ? (
              <RouteSkeleton pathname={location.pathname} search={location.search} />
            ) : (
              <Outlet />
            )}
          </Suspense>
        </div>
      </main>
      <RenewalToast />
    </div>
  )
}

const SETTINGS_TABS: readonly SettingsTab[] = [
  'account',
  'email',
  'goals',
  'tracking',
  'privacy',
  'import',
  'status',
  'billing',
]

/** The skeleton that matches the page being opened, so nothing jumps when it arrives. */
function RouteSkeleton({ pathname, search }: { pathname: string; search: string }) {
  const skeleton = (() => {
    if (pathname.startsWith('/dashboard')) return <DashboardSkeleton />
    if (pathname === '/applications/new') return <NewApplicationSkeleton />
    if (pathname.startsWith('/applications/')) return <ApplicationDetailSkeleton />
    if (pathname.startsWith('/applications')) return <ApplicationsSkeleton />
    if (pathname.startsWith('/calendar')) return <CalendarSkeleton />
    if (pathname.startsWith('/follow-ups')) return <FollowUpsSkeleton />
    if (pathname.startsWith('/resumes')) return <ResumesSkeleton />
    if (pathname.startsWith('/report')) return <ReportSkeleton />
    if (pathname.startsWith('/extension')) return <ExtensionSkeleton />
    if (pathname.startsWith('/inbox')) return <InboxSkeleton />
    if (pathname.startsWith('/settings')) {
      const tab = new URLSearchParams(search).get('tab')
      return <SettingsSkeleton tab={SETTINGS_TABS.find((t) => t === tab) ?? 'account'} />
    }
    return null
  })()
  return (
    <div role="status" aria-label="Loading page">
      {skeleton}
    </div>
  )
}
