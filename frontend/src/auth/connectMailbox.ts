/*
 * The browser's half of connecting Gmail or Outlook (backend: services/mailbox.py). Like signing in with
 * Google (googleSignIn.ts): `flow` is a signed note that says who started this and where, so a
 * link made by someone else can't connect their mailbox to your account.
 */
const KEY = 'jobbear.mailbox-flow'

interface Trip {
  flow: string
  /** The page to go back to. */
  back: string
}

/** Keep the note and go to Google or Microsoft. False if the browser blocks storage. */
export function leaveToConnect(
  { url, flow }: { url: string; flow: string },
  back: string,
  go: (url: string) => void = (to) => window.location.assign(to),
): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ flow, back }))
  } catch {
    return false
  }
  go(url)
  return true
}

/** The note, once: a second visit to the return page has nothing to use. */
export function takeTrip(): Trip | null {
  try {
    const saved = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
    return saved ? (JSON.parse(saved) as Trip) : null
  } catch {
    return null
  }
}
