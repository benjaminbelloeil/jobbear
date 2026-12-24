/**
 * A tab left open during a release: the page files it still wants were replaced by new ones,
 * so opening the next page fails and the error page shows. Reloading fetches the new version,
 * at the address the user was going to, so the error page does that by itself, once.
 *
 * Only the ErrorBoundary calls it, not every failed file: a background file can fail while
 * someone is filling in a form, and reloading then would throw their text away.
 */
const KEY = 'jobbear.reloaded-at'
/** If the file is still missing after a reload, show the error page instead of looping. */
const PAUSE_MS = 60_000

const missingFiles = new WeakSet<object>()

/** Remember which errors are missing files. Vite names them, so no browser wording to match. */
export function watchForMissingFiles() {
  window.addEventListener('vite:preloadError', (event) => {
    if (event.payload instanceof Object) missingFiles.add(event.payload)
  })
}

/** Reload if `error` is a missing page file. True when it did. */
export function reloadIfStale(
  error: unknown,
  reload: () => void = () => window.location.reload(),
): boolean {
  if (!(error instanceof Object) || !missingFiles.has(error)) return false
  // Offline, a reload would swap our error page for the browser's own.
  if (!navigator.onLine) return false
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < PAUSE_MS) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Storage blocked: we couldn't tell a loop from a first try, so don't reload.
    return false
  }
  reload()
  return true
}
