import { Suspense, useEffect } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import { sampleEmails, sampleGoals } from '../sample/data'
import useSidebarCollapsed from '../hooks/useSidebarCollapsed'
import { prefetchPages } from '../pages/lazyPages'
import {
  ApplicationDetailSkeleton,
  ApplicationsSkeleton,
  CalendarSkeleton,
  DashboardSkeleton,
  InboxSkeleton,
  NewApplicationSkeleton,
  ProfileSkeleton,
  ResumesSkeleton,
  SettingsSkeleton,
  type SettingsTab,
} from './states/skeletons'
import Sidebar, { RAIL_PADDING } from './Sidebar'

export default function Layout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [collapsed, toggleCollapsed] = useSidebarCollapsed()

  // Once the first page is up, quietly load the others so tab switches are instant.
  useEffect(() => prefetchPages(), [])

  const handleLogout = () => {
    tokenStorage.clear()
    // TODO(me): also clear cached queries (queryClient.clear()) so the next login starts fresh.
    navigate('/login')
  }

  // TODO(me): replace the sample count with the length of your review-queue query.
  const items = [
    { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' as const },
    { to: '/applications', label: 'Applications', icon: 'applications' as const },
    { to: '/calendar', label: 'Calendar', icon: 'calendar' as const, mobileTopBar: true },
    { to: '/resumes', label: 'Resumes', icon: 'resume' as const },
    { to: '/inbox', label: 'Inbox', icon: 'inbox' as const, count: sampleEmails.length },
    {
      to: '/profile',
      label: 'Profile',
      icon: 'profile' as const,
      mobileTopBar: true,
      footer: true,
    },
    {
      to: '/settings',
      label: 'Settings',
      icon: 'settings' as const,
      mobileTopBar: true,
      footer: true,
    },
  ]

  // TODO(me): this week's progress per goal; applications come from GET /stats/weekly.
  const goals = sampleGoals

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
        onLogout={handleLogout}
        goals={goals}
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
      />
      <main
        id="main"
        className={`transition-[padding] duration-300 ease-arrive motion-reduce:transition-none ${
          collapsed ? RAIL_PADDING : 'lg:pl-60'
        }`}
      >
        {/* Keyed by route so each view arrives with a short fade (continuity, not choreography). */}
        <div
          key={location.pathname}
          className="view-in px-4 pt-6 pb-32 sm:px-8 lg:px-10 lg:pt-10 lg:pb-16"
        >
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
    </div>
  )
}

const SETTINGS_TABS: readonly SettingsTab[] = ['ai', 'email', 'goals', 'tracking', 'privacy']

/** The skeleton that matches the page being opened, so nothing jumps when it arrives. */
function RouteSkeleton({ pathname, search }: { pathname: string; search: string }) {
  const skeleton = (() => {
    if (pathname.startsWith('/dashboard')) return <DashboardSkeleton />
    if (pathname === '/applications/new') return <NewApplicationSkeleton />
    if (pathname.startsWith('/applications/')) return <ApplicationDetailSkeleton />
    if (pathname.startsWith('/applications')) return <ApplicationsSkeleton />
    if (pathname.startsWith('/calendar')) return <CalendarSkeleton />
    if (pathname.startsWith('/resumes')) return <ResumesSkeleton />
    if (pathname.startsWith('/inbox')) return <InboxSkeleton />
    if (pathname.startsWith('/profile')) return <ProfileSkeleton />
    if (pathname.startsWith('/settings')) {
      const tab = new URLSearchParams(search).get('tab')
      return <SettingsSkeleton tab={SETTINGS_TABS.find((t) => t === tab) ?? 'ai'} />
    }
    return null
  })()
  return (
    <div role="status" aria-label="Loading page">
      {skeleton}
    </div>
  )
}
