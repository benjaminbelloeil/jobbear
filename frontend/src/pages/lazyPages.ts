import { lazy } from 'react'

/*
 * Every app page is its own chunk, loaded on demand (React.lazy), so the first download
 * stays small. Once the app is up and the browser is idle, prefetchPages() warms the rest,
 * so switching tabs later is instant; the per-page skeleton only shows if a chunk still
 * isn't there.
 */

const loaders = {
  dashboard: () => import('./Dashboard'),
  applications: () => import('./Applications'),
  newApplication: () => import('./NewApplication'),
  applicationDetail: () => import('./ApplicationDetail'),
  followUps: () => import('./FollowUps'),
  connectGmail: () => import('./ConnectGmail'),
  calendar: () => import('./Calendar'),
  resumes: () => import('./Resumes'),
  searchReport: () => import('./SearchReport'),
  extension: () => import('./Extension'),
  inbox: () => import('./Inbox'),
  profile: () => import('./Profile'),
  settings: () => import('./Settings'),
  login: () => import('./Login'),
  verifySignIn: () => import('./VerifySignIn'),
  googleSignIn: () => import('./GoogleSignIn'),
  welcome: () => import('./Welcome'),
  landingEs: () => import('./LandingEs'),
  emailTracker: () => import('./EmailTracker'),
  privacy: () => import('./legal/Privacy'),
  terms: () => import('./legal/Terms'),
  privacyEs: () => import('./legal/PrivacyEs'),
  termsEs: () => import('./legal/TermsEs'),
}

export const Dashboard = lazy(loaders.dashboard)
export const Applications = lazy(loaders.applications)
export const NewApplication = lazy(loaders.newApplication)
export const ApplicationDetail = lazy(loaders.applicationDetail)
export const FollowUps = lazy(loaders.followUps)
export const ConnectGmail = lazy(loaders.connectGmail)
export const Calendar = lazy(loaders.calendar)
export const Resumes = lazy(loaders.resumes)
export const SearchReport = lazy(loaders.searchReport)
export const Extension = lazy(loaders.extension)
export const Inbox = lazy(loaders.inbox)
export const Profile = lazy(loaders.profile)
export const Welcome = lazy(loaders.welcome)
export const Settings = lazy(loaders.settings)
export const Login = lazy(loaders.login)
export const VerifySignIn = lazy(loaders.verifySignIn)
export const GoogleSignIn = lazy(loaders.googleSignIn)
export const LandingEs = lazy(loaders.landingEs)
export const EmailTracker = lazy(loaders.emailTracker)
export const Privacy = lazy(loaders.privacy)
export const Terms = lazy(loaders.terms)
export const PrivacyEs = lazy(loaders.privacyEs)
export const TermsEs = lazy(loaders.termsEs)

let prefetched = false

/** Load the remaining page chunks in the background, once, when the browser is idle. */
export function prefetchPages() {
  if (prefetched) return
  prefetched = true
  const run = () => {
    for (const load of Object.values(loaders)) void load().catch(() => {})
  }
  // Safari has no requestIdleCallback; a short timeout does the same job there.
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 3000 })
  } else {
    setTimeout(run, 1500)
  }
}
