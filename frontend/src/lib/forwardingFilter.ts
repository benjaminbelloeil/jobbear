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

/**
 * Looked for in the subject and the body, so they are phrases: "interview" alone would also
 * match newsletters and private mail. Each one is typed into Outlook by hand, so none repeats
 * what a shorter one already catches ("received your application" contains "your application").
 */
export const DEFAULT_KEYWORDS = [
  'your application',
  'thank you for applying',
  'thanks for applying',
  'application received',
  'you applied',
  'thank you for your interest',
  'interview invitation',
  'interview with',
  'schedule an interview',
  'phone screen',
  'your interview',
  'online assessment',
  'your assessment',
  'coding challenge',
  'hiring team',
  'talent acquisition',
  'other candidates',
  'job offer',
  'offer letter',
  // Spanish. "tu solicitud" is left out: banks and shops use it as much as employers do.
  'tu postulación',
  'su postulación',
  'postularte',
  'tu candidatura',
  'su candidatura',
  'proceso de selección',
  'tu entrevista',
  'entrevista con',
  'entrevista para',
  'prueba técnica',
  'otros candidatos',
  'para el puesto',
  'carta oferta',
  'oferta de trabajo',
  'recursos humanos',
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

/** For Gmail's "Has the words" box: from a hiring tool, or any of the words anywhere. */
export function gmailFilter(keywords: string[]): string {
  const from = `from:(${HIRING_SENDERS.join(' OR ')})`
  if (keywords.length === 0) return from
  return [from, ...keywords.map((word) => `"${word}"`)].join(' OR ')
}
