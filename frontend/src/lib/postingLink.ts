/**
 * Links JobBear can read a posting from: the same sites as
 * backend/app/integrations/job_postings.py, which does the real check.
 */
const HOSTS = /^((job-)?boards\.greenhouse\.io|jobs(\.eu)?\.lever\.co|jobs\.ashbyhq\.com)$/

const SMART_RECRUITERS = /^\/[^/]+\/\d+(-|\/|$)/
const WORKABLE = /^\/[^/]+\/j\/[^/]+/

export function canReadPosting(link: string): boolean {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return false
  }
  // A company's own careers page that shows a Greenhouse or Ashby posting.
  if (url.searchParams.has('gh_jid') || url.searchParams.has('ashby_jid')) return true
  if (url.hostname === 'apply.workable.com') return WORKABLE.test(url.pathname)
  if (url.hostname === 'jobs.smartrecruiters.com') return SMART_RECRUITERS.test(url.pathname)
  return HOSTS.test(url.hostname) && url.pathname.split('/').filter(Boolean).length >= 2
}
