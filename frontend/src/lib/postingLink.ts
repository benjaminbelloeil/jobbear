/**
 * Links JobBear can read a posting from: the same sites as
 * backend/app/integrations/job_postings.py, which does the real check.
 */
const HOSTS = /^((job-)?boards\.greenhouse\.io|jobs(\.eu)?\.lever\.co|jobs\.ashbyhq\.com)$/

export function canReadPosting(link: string): boolean {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return false
  }
  // A company's own careers page that shows a Greenhouse or Ashby posting.
  if (url.searchParams.has('gh_jid') || url.searchParams.has('ashby_jid')) return true
  return HOSTS.test(url.hostname) && url.pathname.split('/').filter(Boolean).length >= 2
}
