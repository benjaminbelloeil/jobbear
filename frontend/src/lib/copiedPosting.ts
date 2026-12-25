/**
 * The job description inside a whole LinkedIn job page that was copied (select all, copy).
 * It sits between LinkedIn's own heading and the first thing LinkedIn puts after it; the text
 * is all there even when the page shows it folded. Null when the text isn't such a page.
 */
const START = /^(about the job|acerca del empleo)$/i
const END =
  /^((…|\.\.\.) ?(more|less|más|menos)|(show|see) (more|less)|(mostrar|ver) (más|menos)|benefits found in job post|set alert for similar jobs|(activar|crear) (una )?alerta .*|seniority level|nivel de antigüedad)$/i

export function linkedInDescription(page: string): string | null {
  const lines = page.split(/\r?\n/).map((line) => line.trim())
  const start = lines.findIndex((line) => START.test(line))
  if (start < 0) return null
  const length = lines.slice(start + 1).findIndex((line) => END.test(line))
  // No end: only part of the page was copied, or LinkedIn changed it. Let the user look.
  if (length < 0) return null
  const text = lines.slice(start + 1, start + 1 + length).join('\n')
  return text.replace(/\n{3,}/g, '\n\n').trim() || null
}

/** For comparing names: no accents, punctuation or capitals. */
export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase()

/** Whether a copied page is about this job: it names both the position and the company. */
export function isAboutJob(page: string, position: string, company: string): boolean {
  const text = ` ${plain(page)} `
  return [position, company].every((name) => plain(name) && text.includes(` ${plain(name)} `))
}
