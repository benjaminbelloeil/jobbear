/*
 * The browser extension connects by opening /connect-extension#key=<hash of its key>. The hash
 * waits in sessionStorage (this tab only), so it survives signing in with Google.
 */
const KEY = 'jobbear.extension-key'
export const CONNECT_PATH = '/connect-extension'

/** Move the hash from the address to this tab's storage. Call before the first render. */
export function keepExtensionKey() {
  const { hash, pathname, search } = window.location
  const key = pathname === CONNECT_PATH && /^#key=([0-9a-f]{64})$/.exec(hash)?.[1]
  if (!key) return
  window.history.replaceState(window.history.state, '', pathname + search)
  try {
    sessionStorage.setItem(KEY, key)
  } catch {
    // Storage is blocked: the page asks to start again from the extension.
  }
}

export function extensionKey(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function clearExtensionKey() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Storage is blocked, so there was nothing in it.
  }
}

/** The code the extension shows too, so you can see that you're connecting your own. */
export const codeOf = (hash: string) => `${hash.slice(0, 3)}-${hash.slice(3, 6)}`.toUpperCase()
