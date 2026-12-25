/* What can be told from a tab's address and title alone, and the address of JobBear's form. */

export const JOBBEAR = 'https://jobbear.org'

const LINKEDIN = /(^|\.)linkedin\.com$/
const INDEED = /(^|\.)indeed\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/

/** LinkedIn and Indeed don't allow tools to read their pages, so the extension never does. */
export function isOffLimits(url) {
  const { hostname } = new URL(url)
  return LINKEDIN.test(hostname) || INDEED.test(hostname)
}

/** The job's own link, without the search around it or the tags that say where you came from. */
function cleanLink(url) {
  if (LINKEDIN.test(url.hostname)) {
    const id =
      url.pathname.match(/^\/jobs\/view\/(?:.*-)?(\d+)/)?.[1] ??
      url.searchParams.get('currentJobId')?.match(/^\d+$/)?.[0]
    if (id) return `https://www.linkedin.com/jobs/view/${id}/`
  }
  if (INDEED.test(url.hostname)) {
    const id = url.searchParams.get('jk') ?? url.searchParams.get('vjk')
    if (id) return `${url.origin}/viewjob?jk=${encodeURIComponent(id)}`
  }
  const link = new URL(url)
  for (const name of [...link.searchParams.keys()]) {
    if (name.startsWith('utm_')) link.searchParams.delete(name)
  }
  return link.href
}

/** The link, and on LinkedIn the role and company that the tab's title names. */
export function fromAddress(address, title) {
  let url
  try {
    url = new URL(address)
  } catch {
    return {}
  }
  if (!['http:', 'https:'].includes(url.protocol)) return {}
  const job = { url: cleanLink(url) }
  // Only on a job's own page: on a search page the title is about the search.
  if (LINKEDIN.test(url.hostname) && url.pathname.startsWith('/jobs/view/')) {
    const text = title.replace(/^\(\d+\+?\) /, '') // "(3) " counts your notifications
    const signedIn = text.match(/^(.+) \| (.+) \| LinkedIn$/)
    const signedOut = text.match(/^(.+?) hiring (.+) in (.+) \| LinkedIn$/)
    if (signedIn) Object.assign(job, { position: signedIn[1], company: signedIn[2] })
    else if (signedOut) {
      Object.assign(job, {
        company: signedOut[1],
        position: signedOut[2],
        location: signedOut[3],
      })
    }
  }
  return job
}

export function formAddress(jobbear, job) {
  return `${jobbear}/applications/new#job=${encodeURIComponent(JSON.stringify(job))}`
}

const words = (text) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .match(/[\p{L}\p{N}+#]+/gu) ?? []

/** Could these be the same role? The company's page often words it a little differently. */
export function similarRole(a, b) {
  const [one, other] = [new Set(words(a)), new Set(words(b))]
  if (one.size === 0 || other.size === 0) return true // nothing to compare
  const shared = [...one].filter((word) => other.has(word)).length
  return shared / Math.min(one.size, other.size) > 0.5
}
