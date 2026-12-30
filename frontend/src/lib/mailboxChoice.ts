import type { ConnectedMailbox, MailProvider } from '../types'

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
export const senderName = ({ provider, email }: ConnectedMailbox) =>
  provider === 'outlook' ? `Outlook, signed in as ${email}` : email

/** Where a sent email shows up. iCloud and Yahoo get a copy: they don't fill the Sent folder. */
export const lookInSent = (provider: MailProvider | null | undefined) =>
  usesPassword(provider) ? 'Look for your copy in your inbox' : 'Look in your Sent folder'

/** For an earlier email: it may have gone from another mailbox than the one connected now. */
export const LOOK_FOR_EARLIER = 'Look in your Sent folder, or for a copy in your inbox'

/** What to write from: one of the connected mailboxes, or an app that opens the draft. */
export interface MailboxChoice {
  box: MailboxId
  /** The id of the connected mailbox. */
  account?: number
}

/** The connected mailbox they chose. If that one is gone, another of the same provider. */
export const chosenAccount = (
  accounts: readonly ConnectedMailbox[],
  choice: MailboxChoice | undefined,
) =>
  accounts.find(({ id }) => id === choice?.account) ??
  accounts.find(({ provider }) => provider === choice?.box)

export const MAILBOX_KEY = 'jobbear.write-from'

/**
 * What this browser last wrote from, such as "gmail 12", so "Write email" asks only once. A
 * shortcut, not a setting: with storage blocked, it just asks again.
 */
export function lastMailbox(): MailboxChoice | undefined {
  try {
    const [saved, account] = (localStorage.getItem(MAILBOX_KEY) ?? '').split(' ')
    const box = MAILBOXES.find((id) => id === saved)
    return box && { box, account: account ? Number(account) : undefined }
  } catch {
    return undefined
  }
}

export function rememberMailbox({ box, account }: MailboxChoice) {
  try {
    localStorage.setItem(MAILBOX_KEY, account === undefined ? box : `${box} ${account}`)
  } catch {
    // Storage blocked: the question comes back next time.
  }
}
