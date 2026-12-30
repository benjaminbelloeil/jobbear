/** Message-IDs JobBear made up, for emails that came without one. No mailbox knows them. */
const MADE_UP = /@jobbear(\.local)?$/

/**
 * Links that open the original of an email in the user's own mailbox, where its attachments are.
 * Forwarding keeps the Message-ID, so it finds that exact email. Null when there is no real one.
 */
export function originalEmail(messageId: string | undefined) {
  const id = messageId?.trim().replace(/^<|>$/g, '')
  if (!id || MADE_UP.test(id)) return null
  const safe = encodeURIComponent(id)
  return {
    gmail: `https://mail.google.com/mail/#search/rfc822msgid%3A${safe}`,
    // Apple's Mail app, on a Mac, iPhone or iPad.
    appleMail: `message://%3C${safe}%3E`,
  }
}

export const onApple = () => /Mac|iPhone|iPad/.test(navigator.userAgent)
