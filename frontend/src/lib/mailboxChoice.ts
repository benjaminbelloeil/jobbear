import type { Mailbox, MailProvider } from '../types'

/**
 * Which mailbox this browser last wrote from, so "Write email" asks only once. A shortcut, not a
 * setting: with storage blocked, it just asks again.
 */
export const MAILBOXES = ['gmail', 'icloud', 'outlook', 'yahoo', 'other'] as const
export type MailboxId = (typeof MAILBOXES)[number]

export const MAILBOX_NAMES: Record<MailboxId, string> = {
  gmail: 'Gmail',
  icloud: 'iCloud',
  outlook: 'Outlook',
  yahoo: 'Yahoo',
  other: 'Other',
}

export type PasswordProvider = 'icloud' | 'yahoo'

/** Connected with an app password. The others have a permission that only sends. */
export const usesPassword = (id: MailboxId | null | undefined): id is PasswordProvider =>
  id === 'icloud' || id === 'yahoo'

export const APP_PASSWORD_HELP: Record<
  PasswordProvider,
  { url: string; how: string; example: string }
> = {
  icloud: {
    url: 'https://support.apple.com/en-us/102654',
    how: 'Make one at account.apple.com, under App-Specific Passwords.',
    example: 'you@icloud.com',
  },
  yahoo: {
    url: 'https://help.yahoo.com/kb/SLN15241.html',
    how: 'Make one in Yahoo’s Account Security page.',
    example: 'you@yahoo.com',
  },
}

/**
 * Where emails go out from, in words. Microsoft tells us who signed in, and a work account can send
 * from another address than that one.
 */
export const senderName = ({ provider, email }: Pick<Mailbox, 'provider' | 'email'>) =>
  provider === 'outlook' ? `Outlook, signed in as ${email}` : (email ?? '')

/** Where a sent email shows up. iCloud and Yahoo get a copy: they don't fill the Sent folder. */
export const lookInSent = (provider: MailProvider | null | undefined) =>
  usesPassword(provider) ? 'Look for your copy in your inbox' : 'Look in your Sent folder'

/** For an earlier email: it may have gone from another mailbox than the one connected now. */
export const LOOK_FOR_EARLIER = 'Look in your Sent folder, or for a copy in your inbox'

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
