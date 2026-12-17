/**
 * Optional crash reporting with Sentry (6.10c), the frontend half of
 * backend/app/integrations/error_tracking.py.
 *
 * Off unless VITE_SENTRY_DSN is set at build time. Even the SDK is only downloaded then (a
 * dynamic import), so a self-hosted build ships and sends nothing. When on: errors only, and
 * no personal data. `dataCollection` turns every category off, and the scrubbers strip query
 * strings from every URL, because `/auth/verify?token=…` carries a sign-in token.
 */
import type { Breadcrumb, ErrorEvent } from '@sentry/react'

type SentryModule = typeof import('@sentry/react')

let sentry: SentryModule | null = null

/** `https://jobbear.org/auth/verify?token=x#y` becomes `https://jobbear.org/auth/verify`. */
export function stripQuery(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? url
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  delete event.user
  if (event.request) {
    if (event.request.url) event.request.url = stripQuery(event.request.url)
    delete event.request.query_string
    delete event.request.cookies
    delete event.request.data
    delete event.request.headers
  }
  return event
}

export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  // Console lines can echo anything the page logged.
  if (crumb.category === 'console') return null
  if (crumb.data) {
    for (const key of ['url', 'from', 'to']) {
      const value = crumb.data[key]
      if (typeof value === 'string') crumb.data[key] = stripQuery(value)
    }
  }
  return crumb
}

/** Start Sentry if this build has a DSN. Safe to call once at startup. */
export async function initErrorTracking(
  dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN,
): Promise<boolean> {
  if (!dsn) return false
  sentry = await import('@sentry/react')
  sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    tracesSampleRate: 0, // errors only, no performance tracing
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  })
  return true
}

/** Report an error the app caught itself (the ErrorBoundary). Does nothing when Sentry is off. */
export function reportError(error: unknown, componentStack?: string | null): void {
  sentry?.captureException(error, componentStack ? { extra: { componentStack } } : undefined)
}
