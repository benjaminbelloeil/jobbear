import type { Application } from '../types'

/*
 * Questions for the user's own AI (ChatGPT, Claude, Gemini), which can search the web where
 * JobBear can't. Copied, never sent from here. They say what the job is and nothing about the user.
 */

/** What is known about one job, one fact a line. */
const facts = (app: Application) =>
  [
    ['Company', app.company?.name],
    ['Website', app.company?.website ?? app.company?.domain],
    ['Role', app.position],
    ['Location', [app.location, app.remote ? 'Remote' : null].filter(Boolean).join(', ')],
    ['Job posting', app.job_url],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join('\n')

/** An AI likes to make up "careers@company.com", and an email there would reach nobody. */
export function findEmailPrompt(apps: Application[]): string {
  const several = apps.length > 1
  return [
    `I applied for ${several ? 'these jobs' : 'this job'} and want to send ${several ? 'each company' : 'the company'} one short follow-up email. Search the web for the address to write to.`,
    ...apps.map((app, index) => (several ? `${index + 1}.\n${facts(app)}` : facts(app))),
    [
      'Look at the job posting and the company’s own careers, contact and about pages. Best first:',
      '- the recruiter or hiring contact for this role',
      '- a careers, jobs or HR mailbox',
      '- a general contact mailbox',
    ].join('\n'),
    [
      'Rules:',
      '- Only give an address you can read on a public page, and link to that page.',
      '- Never guess one from a pattern like first.last@company.com.',
      '- Make sure it is the same company, not another one with a similar name.',
      '- Leave out no-reply addresses.',
      '- If there is none, say “No public email”, and tell me if they have a contact form instead.',
    ].join('\n'),
    `Answer with ${several ? 'one line per company: its name, the address' : 'the address'}, who reads it, and the link.`,
  ].join('\n\n')
}

export function findPostingPrompt(app: Application): string {
  return [
    'I applied for this job and want to keep a copy of its description. Search the web for the posting.',
    facts(app),
    [
      'Try the link first if there is one, then the company’s own careers page, then job boards.',
      'Make sure it is this role at this company.',
    ].join(' '),
    [
      'Rules:',
      '- Give me the full description word for word: no summary, nothing added.',
      '- Never fill gaps from memory or from similar jobs.',
      '- If you can’t open it, say so and list the links you found, so I can copy it myself.',
    ].join('\n'),
    'Answer with the link on the first line and the description below it, as plain text.',
  ].join('\n\n')
}
