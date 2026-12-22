/**
 * What to forward to JobBear: turning a user's own words into a Gmail search.
 *
 * Hiring tools send most application email, so their senders are always included in Gmail's
 * filter; the words catch companies that write from their own address. Job alerts still
 * match some words, and the backend drops them before the AI sees them.
 */
export const HIRING_SENDERS = [
  'greenhouse.io',
  'lever.co',
  'ashbyhq.com',
  'myworkday.com',
  'icims.com',
  'smartrecruiters.com',
]

export const DEFAULT_KEYWORDS = [
  'your application',
  'thank you for applying',
  'application received',
  'interview',
  'assessment',
  'job offer',
]

/** "Interview,  your application," → ['Interview', 'your application']. Order kept, no repeats. */
export function parseKeywords(text: string): string[] {
  const seen = new Set<string>()
  return text
    .split(/[,\n]/)
    .map((word) =>
      word
        // Characters that mean something in a Gmail search would break the filter.
        .replace(/["(){}]/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((word) => {
      const key = word.toLowerCase()
      if (!word || seen.has(key)) return false
      seen.add(key)
      return true
    })
}

/** For Gmail's "Has the words" box: from a hiring tool, or any of the words in the subject. */
export function gmailFilter(keywords: string[]): string {
  const from = `from:(${HIRING_SENDERS.join(' OR ')})`
  if (keywords.length === 0) return from
  return `${from} OR subject:(${keywords.map((word) => `"${word}"`).join(' OR ')})`
}
