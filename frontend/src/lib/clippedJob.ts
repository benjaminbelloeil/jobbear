/*
 * A job sent by the browser extension (extension/): it opens
 * /applications/new#job=<the job, as JSON>.
 *
 * Any site can make such a link, so nothing here is trusted: every field is checked, it only
 * fills in the form, and the user saves it. It is taken out of the address before the app starts
 * and waits in sessionStorage (this tab only), so it survives signing in.
 */
import { LIMITS } from './applicationForm'
import { isWebLink } from './webLink'

const KEY = 'jobbear.clipped-job'
const PREFIX = '#job='

export interface ClippedJob {
  job_url: string
  position: string
  company: string
  location: string
  remote: boolean
  posting_text: string
}

/** Move the job from the address to this tab's storage. Call before the first render. */
export function keepClippedJob() {
  const { hash, pathname, search } = window.location
  if (!hash.startsWith(PREFIX)) return
  window.history.replaceState(window.history.state, '', pathname + search)
  try {
    sessionStorage.setItem(KEY, decodeURIComponent(hash.slice(PREFIX.length)))
  } catch {
    // A broken link, or storage is blocked: the form opens empty.
  }
}

/** The waiting job, or null. Reading it changes nothing; clear it once the form has it. */
export function clippedJob(): ClippedJob | null {
  let sent: Record<string, unknown>
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    sent = value as Record<string, unknown>
  } catch {
    return null
  }
  const text = (name: string, max: number) => {
    const value = sent[name]
    return typeof value === 'string' ? value.trim().slice(0, max) : ''
  }
  const link = text('url', LIMITS.job_url + 1)
  const job = {
    // A link cut short would lead nowhere, so one that is too long is left out.
    job_url: link.length <= LIMITS.job_url && isWebLink(link) ? link : '',
    position: text('position', LIMITS.position),
    company: text('company', 200),
    location: text('location', LIMITS.location),
    remote: sent.remote === true,
    posting_text: text('description', LIMITS.posting_text),
  }
  return Object.values(job).some(Boolean) ? job : null
}

export function clearClippedJob() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Storage is blocked, so there was nothing in it.
  }
}
