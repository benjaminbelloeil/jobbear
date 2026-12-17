import type { ErrorEvent } from '@sentry/react'

import {
  initErrorTracking,
  reportError,
  scrubBreadcrumb,
  scrubEvent,
  stripQuery,
} from './errorTracking'

describe('errorTracking', () => {
  it('stays off without a DSN, and reporting is then a no-op', async () => {
    expect(await initErrorTracking(undefined)).toBe(false)
    expect(await initErrorTracking('')).toBe(false)
    expect(() => reportError(new Error('boom'))).not.toThrow()
  })

  it('strips query strings and fragments from URLs', () => {
    expect(stripQuery('https://jobbear.org/auth/verify?token=secret')).toBe(
      'https://jobbear.org/auth/verify',
    )
    expect(stripQuery('/inbox#email-3')).toBe('/inbox')
    expect(stripQuery('/dashboard')).toBe('/dashboard')
  })

  it('removes what identifies a person from an event', () => {
    const event = {
      type: undefined,
      user: { email: 'me@example.com' },
      request: {
        url: 'https://jobbear.org/auth/verify?token=secret',
        query_string: 'token=secret',
        cookies: { session: 'abc' },
        data: '{"email":"me@example.com"}',
        headers: { Authorization: 'Bearer jwt' },
      },
    } as ErrorEvent

    const scrubbed = scrubEvent(event)

    expect(scrubbed.user).toBeUndefined()
    expect(scrubbed.request).toEqual({ url: 'https://jobbear.org/auth/verify' })
  })

  it('drops console breadcrumbs and strips URLs from the rest', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'token=secret' })).toBeNull()
    expect(
      scrubBreadcrumb({
        category: 'navigation',
        data: { from: '/auth/verify?token=secret', to: '/dashboard' },
      }),
    ).toEqual({ category: 'navigation', data: { from: '/auth/verify', to: '/dashboard' } })
    expect(
      scrubBreadcrumb({ category: 'fetch', data: { url: 'https://api.jobbear.org/emails?q=x' } }),
    ).toEqual({ category: 'fetch', data: { url: 'https://api.jobbear.org/emails' } })
  })
})
