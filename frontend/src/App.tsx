import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'

import OnboardingGate from './auth/OnboardingGate'
import RequireAuth from './auth/RequireAuth'
import ErrorBoundary from './components/ErrorBoundary'
import Layout from './components/Layout'
import LoadingScreen, { RouteLoading } from './components/LoadingScreen'
import { SkeletonColors } from './components/Skeleton'
import Landing from './pages/Landing'
import {
  ApplicationDetail,
  Applications,
  Calendar,
  ConnectMailbox,
  Dashboard,
  EmailTracker,
  Extension,
  FollowUps,
  Inbox,
  GoogleSignIn,
  LandingEs,
  Login,
  NewApplication,
  Privacy,
  PrivacyEs,
  Resumes,
  SearchReport,
  Settings,
  Terms,
  TermsEs,
  VerifySignIn,
  Welcome,
} from './pages/lazyPages'
import NotFound from './pages/NotFound'

// The landing page loads eagerly (it's the front door); every app page is its own lazy
// chunk (pages/lazyPages.ts). The first load shows the full-page loading screen; moving
// between pages inside the app shows that page's skeleton instead (see Layout).
// Dev-only pages; lazy so they never ship in the production bundle.
const Styleguide = import.meta.env.DEV ? lazy(() => import('./dev/Styleguide')) : null

/** Dev-only: throws on render, to preview the error page at /__error. */
function Crash(): never {
  throw new Error('This is a test crash from the /__error route.')
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Keep what a page showed for as long as the tab is open. Coming back shows it at once, and
      // it still refreshes behind. Logging out clears it.
      gcTime: Infinity,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

function AppRoutes() {
  const { pathname } = useLocation()

  // Every app page sits behind RequireAuth: no token → /login (a demo build skips it).
  return (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<RouteLoading />}>
        <Routes>
          <Route index element={<Landing />} />
          <Route path="/es" element={<LandingEs />} />
          <Route path="/login" element={<Login />} />
          <Route path="/email-job-tracker" element={<EmailTracker />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/privacidad" element={<PrivacyEs />} />
          <Route path="/terminos" element={<TermsEs />} />
          {/* The emailed sign-in link lands here (backend: services/magic_link.py). */}
          <Route path="/auth/verify" element={<VerifySignIn />} />
          {/* Google and Microsoft send people back here (backend: services/google_signin.py). */}
          <Route path="/auth/google" element={<GoogleSignIn />} />
          <Route element={<RequireAuth />}>
            {/* Full-screen setup, outside the app shell. */}
            <Route path="/welcome" element={<Welcome />} />
            <Route element={<Layout />}>
              <Route
                path="/dashboard"
                element={
                  <OnboardingGate>
                    <Dashboard />
                  </OnboardingGate>
                }
              />
              <Route path="/applications" element={<Applications />} />
              <Route path="/applications/new" element={<NewApplication />} />
              <Route path="/applications/:id" element={<ApplicationDetail />} />
              <Route path="/follow-ups" element={<FollowUps />} />
              {/* Google and Microsoft send people back here (backend: services/mailbox.py). */}
              <Route path="/auth/gmail" element={<ConnectMailbox provider="gmail" />} />
              <Route path="/auth/outlook" element={<ConnectMailbox provider="outlook" />} />
              <Route path="/calendar" element={<Calendar />} />
              {/* Profile moved into Settings; old links and bookmarks still land on it. */}
              <Route path="/profile" element={<ProfileMoved />} />
              <Route path="/resumes" element={<Resumes />} />
              <Route path="/report" element={<SearchReport />} />
              <Route path="/extension" element={<Extension />} />
              <Route path="/inbox" element={<Inbox />} />
              <Route path="/settings" element={<Settings />} />
              {Styleguide && <Route path="/styleguide" element={<Styleguide />} />}
            </Route>
          </Route>
          {import.meta.env.DEV && <Route path="/__error" element={<Crash />} />}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}

function ProfileMoved() {
  return <Navigate to={`/settings?tab=account${useLocation().hash}`} replace />
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SkeletonColors>
          <AppRoutes />
        </SkeletonColors>
        {/* One full-page loading screen, shown while any page's code loads. */}
        <LoadingScreen />
      </BrowserRouter>
    </QueryClientProvider>
  )
}
