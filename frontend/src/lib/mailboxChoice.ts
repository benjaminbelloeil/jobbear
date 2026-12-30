/**
 * Which mailbox this browser last wrote from, so "Write email" asks only once. A shortcut, not a
 * setting: with storage blocked, it just asks again.
 */
export const MAILBOXES = ['gmail', 'icloud', 'outlook', 'other'] as const
export type MailboxId = (typeof MAILBOXES)[number]

export const MAILBOX_NAMES: Record<MailboxId, string> = {
  gmail: 'Gmail',
  icloud: 'iCloud',
  outlook: 'Outlook',
  other: 'Other',
}

export const MAILBOX_KEY = 'jobbear.write-from'

export function lastMailbox(): MailboxId | undefined {
  try {
    const saved = localStorage.getItem(MAILBOX_KEY)
    return MAILBOXES.find((id) => id === saved)
  } catch {
    return undefined
  }
}

export function rememberMailbox(id: MailboxId) {
  try {
    localStorage.setItem(MAILBOX_KEY, id)
  } catch {
    // Storage blocked: the question comes back next time.
  }
}
