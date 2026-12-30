/** Message-IDs JobBear made up, for emails that came without one. No mailbox knows them. */
const MADE_UP = /@jobbear(\.local)?$/

/**
 * Links to an email in the user's own mailbox, where its attachments are. Forwarding keeps the
 * Message-ID, so with a real one they find that exact email. Gmail can also search the subject.
 */
export function originalEmail(messageId: string | undefined, subject: string) {
  const id = messageId?.trim().replace(/^<|>$/g, '')
  const real = id && !MADE_UP.test(id) ? id : undefined
  const words = subject.replaceAll('"', ' ').trim()
  const search = real ? `rfc822msgid:${real}` : words && `subject:"${words}"`
  return {
    gmail: search ? `https://mail.google.com/mail/#search/${encodeURIComponent(search)}` : null,
    // Apple's Mail app, on a Mac, iPhone or iPad.
    appleMail: real ? `message://%3C${encodeURIComponent(real)}%3E` : null,
  }
}

/** These have no link to one email, so the user searches there for the subject. */
export const INBOXES = {
  outlook: 'https://outlook.live.com/mail/',
  icloud: 'https://www.icloud.com/mail/',
  yahoo: 'https://mail.yahoo.com/',
} as const

export const onApple = () => /Mac|iPhone|iPad/.test(navigator.userAgent)
