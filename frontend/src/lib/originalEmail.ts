/** Message-IDs JobBear made up, for emails that came without one. No mailbox knows them. */
const MADE_UP = /@jobbear(\.local)?$/

/**
 * Links to an email in the user's own mailbox, where its attachments are. They find it by its
 * Message-ID, or in Gmail by the subject. Only right in the mailbox the ID comes from: Outlook
 * gives a forward a new one (forwarded_from).
 */
export function originalEmail(messageId: string | undefined, subject: string) {
  const id = messageId?.trim().replace(/^<|>$/g, '')
  const real = id && !MADE_UP.test(id) ? id : undefined
  const search = real ? `rfc822msgid:${real}` : bySubject(subject)
  return {
    gmail: search ? `https://mail.google.com/mail/#search/${encodeURIComponent(search)}` : null,
    // Apple's Mail app, on a Mac, iPhone or iPad.
    appleMail: real ? `message://%3C${encodeURIComponent(real)}%3E` : null,
  }
}

/** What to type in the search box of Gmail or Outlook to find an email. */
export function bySubject(subject: string) {
  const words = subject.replaceAll('"', ' ').trim()
  return words && `subject:"${words}"`
}

/** No link opens one email or starts a search in these: tried in Outlook, December 2026. */
export const INBOXES = {
  outlook: 'https://outlook.live.com/mail/0/',
  icloud: 'https://www.icloud.com/mail/',
  yahoo: 'https://mail.yahoo.com/',
} as const

export const onApple = () => /Mac|iPhone|iPad/.test(navigator.userAgent)
