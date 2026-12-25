/*
 * Talking to the browser extension from JobBear's own pages. Its site.js marks the page and passes
 * questions on to extension/background.js. Only the hash of its key ever comes back.
 */

export interface ExtensionAnswer {
  /** Connected, to this account. */
  email?: string
  /** Not connected yet and willing: the hash to store. */
  offer?: string
  /** It couldn't reach the API, so nobody knows. */
  unknown?: boolean
}

const WAIT_MS = 8000

/** Its version, or null when this browser doesn't have it. */
export const installedExtension = () => document.documentElement.dataset.jobbearExtension ?? null

/** null when the extension gives no answer: just removed, or updated while this page was open. */
export function askExtension(
  question: 'hello' | 'connect' | 'connected',
): Promise<ExtensionAnswer | null> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID()
    const finish = (answer: ExtensionAnswer | null) => {
      window.clearTimeout(timer)
      window.removeEventListener('message', hear)
      resolve(answer)
    }
    const hear = ({ source, data }: MessageEvent) => {
      const reply = data as { from?: string; id?: string; answer?: ExtensionAnswer } | null
      if (source === window && reply?.from === 'jobbear-extension' && reply.id === id)
        finish(reply.answer ?? null)
    }
    const timer = window.setTimeout(() => finish(null), WAIT_MS)
    window.addEventListener('message', hear)
    window.postMessage({ to: 'jobbear-extension', id, ask: question }, window.location.origin)
  })
}
