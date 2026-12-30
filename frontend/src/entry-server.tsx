/* eslint-disable react-refresh/only-export-components -- build-time only, never hot-reloaded */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'

import EmailTracker from './pages/EmailTracker'
import Landing from './pages/Landing'
import LandingEs from './pages/LandingEs'
import Privacy from './pages/legal/Privacy'
import PrivacyEs from './pages/legal/PrivacyEs'
import Terms from './pages/legal/Terms'
import TermsEs from './pages/legal/TermsEs'

/*
 * Used only while building (scripts/prerender.ts): turns a public page into HTML, so search
 * engines and AI crawlers get its text without running JavaScript. In the browser, main.tsx
 * draws the page again from scratch, behind the loading screen.
 */
export { headTags, hiddenHead, sitemap } from './seo/head'
export { APP_PATHS, PUBLIC_PAGES, SITE_URL } from './seo/pages'

const PAGES: Record<string, ComponentType> = {
  '/': Landing,
  '/es': LandingEs,
  '/email-job-tracker': EmailTracker,
  '/privacy': Privacy,
  '/terms': Terms,
  '/privacidad': PrivacyEs,
  '/terminos': TermsEs,
}

export function renderPage(path: string): string {
  const Page = PAGES[path]
  if (!Page) throw new Error(`entry-server.tsx has no component for ${path}`)
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <StaticRouter location={path}>
        <Page />
      </StaticRouter>
    </QueryClientProvider>,
  )
}
