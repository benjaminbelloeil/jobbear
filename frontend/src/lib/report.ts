/*
 * The search report: what a job search looks like so far, in one finding and a few counts.
 * Built only from totals the stats endpoints already return, so there is no company, job title
 * or email in it that could end up in a shared image.
 *
 * The headline is written as "I", because the person sharing the image is the one saying it.
 */
import type { ApplicationSource, SourceStat, StatsSummary } from '../types'
import { compareRates, countOf, MIN_TO_COMPARE, type Comparison } from './evidence'

/** Channel names as they read in the middle of a sentence. */
export const CHANNEL_IN_TEXT: Record<ApplicationSource, string> = {
  ATS: 'job boards',
  REFERRAL: 'referrals',
  LINKEDIN: 'LinkedIn',
  COMPANY_SITE: 'company sites',
  OTHER: 'other channels',
}

export interface SearchReport {
  total: number
  /** Got any answer, rejections included. */
  replied: number
  interviewed: number
  verdict: Comparison<SourceStat>['verdict']
  headline: string
  /** The numbers behind the headline. */
  detail: string
  /** One thing to do about it this week. */
  nextStep: string
}

/** "Other" is a mix of everything else, not a channel someone can choose to use more. */
export function compareChannels(sources: SourceStat[]): Comparison<SourceStat> {
  return compareRates(sources.filter((row) => row.source !== 'OTHER'))
}

const replies = (row: SourceStat) =>
  `${countOf(row.response_rate, row.applications)} of ${row.applications}`

/** The shortest way to a first comparison: fill up the two channels that are furthest along. */
function whatIsMissing(sources: SourceStat[]): string {
  const [first, second] = sources
    .filter((row) => row.source !== 'OTHER' && row.applications > 0)
    .sort((a, b) => b.applications - a.applications)
  if (!first || !second) {
    return `Try a second channel. Once two have ${MIN_TO_COMPARE} applications each, JobBear can start comparing.`
  }
  const missing = [first, second]
    .filter((row) => row.applications < MIN_TO_COMPARE)
    .map((row, index) => {
      const count = MIN_TO_COMPARE - row.applications
      const noun = index > 0 ? '' : count === 1 ? ' application' : ' applications'
      return `${count} more${noun} through ${CHANNEL_IN_TEXT[row.source]}`
    })
  return `Log ${missing.join(' and ')}, and JobBear can start comparing.`
}

function withoutAWinner(best: SourceStat, worst: SourceStat): string {
  if (best.response_rate === 0) {
    return 'Neither channel has a reply yet, so try changing the resume or the roles first.'
  }
  if (best.response_rate === worst.response_rate) {
    return 'Keep using both. They get replies equally often so far.'
  }
  return 'Keep using both. A gap this size can still be luck, so don’t drop one over it.'
}

export function buildReport(summary: StatsSummary, sources: SourceStat[]): SearchReport {
  const counts = {
    total: summary.total,
    replied: countOf(summary.response_rate, summary.total),
    interviewed: countOf(summary.interview_rate, summary.total),
  }
  const result = compareChannels(sources)

  if (result.verdict === 'too_early') {
    return {
      ...counts,
      verdict: result.verdict,
      headline: 'Too early to tell what gets me replies.',
      detail: `A fair comparison needs two channels with ${MIN_TO_COMPARE} applications each.`,
      nextStep: whatIsMissing(sources),
    }
  }

  const best = CHANNEL_IN_TEXT[result.best.source]
  const worst = CHANNEL_IN_TEXT[result.worst.source]
  const detail = `${replies(result.best)} replied through ${best}, ${replies(result.worst)} through ${worst}.`

  if (result.verdict === 'unclear') {
    return {
      ...counts,
      verdict: result.verdict,
      headline: 'No channel is a clear winner yet.',
      detail,
      nextStep: withoutAWinner(result.best, result.worst),
    }
  }
  return {
    ...counts,
    verdict: result.verdict,
    headline: `I hear back more from ${best} than from ${worst}.`,
    detail,
    nextStep: `Move some of this week’s time from ${worst} to ${best}, then see if it holds.`,
  }
}
