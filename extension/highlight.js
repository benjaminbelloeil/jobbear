/*
 * What you highlighted on LinkedIn or Indeed. Usually that is the description alone. On LinkedIn
 * you can start higher up, at the job's title, and the lines above "About the job" also give the
 * role, company and place. They only fill in the form: you check them before saving.
 */
const START = /^(about the job|acerca del empleo)$/i
const END =
  /^((…|\.\.\.) ?(more|less|más|menos)|(show|see) (more|less)|(mostrar|ver) (más|menos)|set alert for similar jobs|(activar|crear) (una )?alerta .*)$/i
// "Zürich, Switzerland · 2 weeks ago · Over 100 applicants"
const PLACE_LINE = / · .*(\bago\b|applicant|clicked apply|\bhace\b|solicitud)/i
const BUTTON =
  /^(share|save|apply|easy apply|show more options|more options|compartir|guardar|solicitar|solicitud sencilla|(mostrar )?más opciones|.* logo|logotipo de .*)$/i
const TOO_SHORT = 40 // a stray word or two, not a description

export function fromHighlight(text) {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim())
  const start = lines.findIndex((line) => START.test(line))
  const place = lines.findIndex((line, i) => PLACE_LINE.test(line) && (start < 0 || i < start))
  const job = {}
  if (place >= 0) {
    const above = lines
      .slice(0, place)
      .map((line) => line.replace(/ \(?with verification\)?$/i, ''))
      .filter((line) => line && !BUTTON.test(line))
    const position = above.pop()
    const company = above.filter((line) => line !== position).pop()
    if (position) job.position = position
    if (company) job.company = company
    job.location = lines[place].split(' · ')[0]
  }
  // Without the heading, whatever is highlighted is the description, minus the lines used above.
  let body = lines.slice(start >= 0 ? start + 1 : place + 1)
  const end = body.findIndex((line) => END.test(line))
  if (end >= 0) body = body.slice(0, end)
  const description = body
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (description.length >= TOO_SHORT) job.description = description.slice(0, 30_000)
  return job
}
