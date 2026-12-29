/**
 * Emails you confirmed that never got a clear answer, by application. Kept in this browser, so
 * closing the page can't turn "maybe sent" into a second copy. Only the key, never the text.
 */
export interface Attempt {
  /** The request_key it went out under. The API sends a key once. */
  key: string
  /**
   * Gmail itself didn't answer, so asking the API again tells nothing new: only the Sent folder
   * knows. Without this, the API wasn't heard, and the same key gets its answer.
   */
  unsure: boolean
}

const name = (applicationId: number) => `jobbear.send.${applicationId}`
// Where the browser keeps nothing (blocked storage), at least until the page is reloaded.
const fallback = new Map<string, string>()

export function getAttempt(applicationId: number): Attempt | undefined {
  try {
    const saved = localStorage.getItem(name(applicationId)) ?? fallback.get(name(applicationId))
    return saved ? (JSON.parse(saved) as Attempt) : undefined
  } catch {
    const saved = fallback.get(name(applicationId))
    return saved ? (JSON.parse(saved) as Attempt) : undefined
  }
}

export function setAttempt(applicationId: number, attempt: Attempt | undefined) {
  fallback.delete(name(applicationId))
  try {
    if (attempt) localStorage.setItem(name(applicationId), JSON.stringify(attempt))
    else localStorage.removeItem(name(applicationId))
  } catch {
    if (attempt) fallback.set(name(applicationId), JSON.stringify(attempt))
  }
}
