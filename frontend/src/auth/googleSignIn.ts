/*
 * The browser's half of "Sign in with Google" (backend: services/google_signin.py).
 *
 * `flow` is a signed note from our API that says which sign-in this browser started. It waits
 * in sessionStorage while you're on Google's page and is sent back with Google's code. A link
 * made by someone else has no matching note here, so it can't sign you in to their account.
 */
const FLOW_KEY = 'jobbear.google-flow'

/**
 * Google's page, opened on one account. The API asks Google to always show the account list
 * (`prompt`); when we know who is coming back, dropping that and naming the account lets
 * Google skip the list if they're still signed in there.
 */
export function withAccount(url: string, email: string): string {
  const to = new URL(url)
  to.searchParams.delete('prompt')
  to.searchParams.set('login_hint', email)
  return to.toString()
}

/** Keep the note and go to Google. False if the browser blocks storage. */
export function leaveForGoogle(
  { url, flow }: { url: string; flow: string },
  go: (url: string) => void = (to) => window.location.assign(to),
): boolean {
  try {
    sessionStorage.setItem(FLOW_KEY, flow)
  } catch {
    return false
  }
  go(url)
  return true
}

/** The note, once: a second visit to the return page has nothing to use. */
export function takeFlow(): string | null {
  try {
    const flow = sessionStorage.getItem(FLOW_KEY)
    sessionStorage.removeItem(FLOW_KEY)
    return flow
  } catch {
    return null
  }
}

/** "Keep me signed in" is ticked on /login but applied after the trip to the email or Google. */
export const REMEMBER_KEY = 'jobbear.remember'

export function saveRemember(remember: boolean) {
  try {
    localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0')
  } catch {
    // Storage blocked: falls back to "not remembered".
  }
}

export function remembered(): boolean {
  try {
    return localStorage.getItem(REMEMBER_KEY) === '1'
  } catch {
    return false
  }
}
