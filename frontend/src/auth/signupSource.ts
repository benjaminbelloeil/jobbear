/*
 * Which link a new person came from: jobbear.org/?from=reddit → "reddit".
 *
 * The tag is read once, when the page opens, and waits in sessionStorage (this tab only, gone
 * when it closes) until they ask to sign in. The API keeps it only if that makes a new account
 * (backend: users.signup_source).
 */
const KEY = 'jobbear.signup-source'

/** `from` is ours; Product Hunt adds `ref`, and newsletters and ad tools add `utm_source`. */
const PARAMS = ['from', 'utm_source', 'ref']

/** The same rule as clean_source in backend/app/schemas/auth.py. */
const TAG = /^[a-z0-9][a-z0-9._-]{0,39}$/

/** Keep the tag of the link that opened this page, if it has one. The latest one wins. */
export function rememberSignupSource(search: string = window.location.search) {
  const params = new URLSearchParams(search)
  const tag = PARAMS.map((name) => params.get(name)?.trim().toLowerCase() ?? '').find((value) =>
    TAG.test(value),
  )
  if (!tag) return
  try {
    sessionStorage.setItem(KEY, tag)
  } catch {
    // Storage blocked: we just won't know where they came from.
  }
}

/** The tag to send with a sign-in, or undefined (which leaves it out of the request). */
export function signupSource(): string | undefined {
  try {
    return sessionStorage.getItem(KEY) ?? undefined
  } catch {
    return undefined
  }
}
