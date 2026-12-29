import type { Application } from '../types'

/*
 * An email to a company, written here and sent from the user's own mailbox. Each link opens a
 * new message with everything filled in; nothing is sent until the user presses Send there.
 * No link can carry a file, so the resume is downloaded next to it, for the user to attach.
 */
export interface Draft {
  to: string
  subject: string
  body: string
}

// In English like the message, whatever the browser's language. `applied_at` has no time: UTC
// keeps it on its own day.
const appliedOn = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
})

// Gmail and Outlook look for words like these, and ask before sending without a file.
const ATTACHED = 'My resume is attached.'

/** The user's own text, with only the sentence about the resume added or taken out. */
export function mentionResume(body: string, attached: boolean): string {
  if (!attached) return body.replace(/\s*My resume is attached\./g, '')
  if (body.includes(ATTACHED)) return body
  const signOff = body.lastIndexOf('\n\nThank you,')
  return signOff < 0
    ? `${body.trimEnd()}\n\n${ATTACHED}`
    : `${body.slice(0, signOff)} ${ATTACHED}${body.slice(signOff)}`
}

/** A first version to edit. It asks about a reply only while there hasn't been one. */
export function firstDraft(
  app: Application,
  name: string | null,
  withResume = false,
): Omit<Draft, 'to'> {
  const company = app.company?.name
  const role = `the ${app.position} role${company ? ` at ${company}` : ''}`
  const noReply = app.status === 'APPLIED' || app.status === 'GHOSTED'
  const middle = noReply
    ? `I applied for ${role} on ${appliedOn.format(new Date(app.applied_at))} and wanted to check in. I’m still interested. Is there any news about my application, or anything else you need from me?`
    : `I’m writing about my application for ${role}.`
  return {
    subject: `${noReply ? 'Following up: ' : ''}${app.position} application`,
    body: [
      'Hello,',
      withResume ? `${middle} ${ATTACHED}` : middle,
      ['Thank you,', name].filter(Boolean).join('\n'),
    ].join('\n\n'),
  }
}

// Not URLSearchParams: it writes a space as "+", which mail apps show as a plus sign.
const query = (fields: Record<string, string>) =>
  Object.entries(fields)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')

export const gmailLink = ({ to, subject, body }: Draft) =>
  `https://mail.google.com/mail/?${query({ view: 'cm', fs: '1', to, su: subject, body })}`

export const outlookLink = ({ to, subject, body }: Draft) =>
  `https://outlook.live.com/mail/0/deeplink/compose?${query({ to, subject, body })}`

/** Line breaks are CRLF here (RFC 6068). The address is encoded, so it can't add a cc. */
export const mailAppLink = ({ to, subject, body }: Draft) =>
  `mailto:${encodeURIComponent(to).replaceAll('%40', '@')}?${query({ subject, body: body.replace(/\r?\n/g, '\r\n') })}`
