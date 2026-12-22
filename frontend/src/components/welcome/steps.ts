import type { OnboardingItem } from '../../types'

export type TaskId = OnboardingItem['id']

/** Every step, in order. Email comes first: it's the slowest to tick (it waits for mail). */
const ALL_TASKS: TaskId[] = ['email', 'ai', 'applications', 'goal']

/**
 * The steps this user walks through.
 *
 * On the hosted app the AI comes with the pass: there is no key to paste and nothing to
 * test, so the AI step is left out. A self-hoster brings their own key and keeps it.
 */
export function tasksFor(hosted: boolean): TaskId[] {
  return hosted ? ALL_TASKS.filter((id) => id !== 'ai') : ALL_TASKS
}

/** Shown on the hosted app while the server has no personal forwarding addresses yet. */
export const HOSTED_EMAIL_PENDING =
  'Your private forwarding address isn’t ready yet. It appears here as soon as it is, with the steps for Gmail and Outlook.'

/**
 * What a step says about itself. The server writes it (services/preferences.py), except one
 * case: on the hosted app, its "connect Gmail" fallback is self-hosting advice a customer
 * can't act on, so they read that their address is on its way instead.
 */
export function detailFor(item: OnboardingItem, hosted: boolean): string {
  if (hosted && item.id === 'email' && !item.done && item.action !== 'forwarding') {
    return HOSTED_EMAIL_PENDING
  }
  return item.detail
}

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five']

/** "Three", for "Three short steps". */
export function countWord(count: number): string {
  return NUMBER_WORDS[count] ?? String(count)
}
