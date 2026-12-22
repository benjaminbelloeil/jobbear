import type { EmailOutcome } from '../../types'

/** One colour and name per outcome, the same on every Settings graph and table. */
export const OUTCOME_META: Record<EmailOutcome, { label: string; detail: string; hex: string }> = {
  updated: {
    label: 'Status updated',
    detail: 'JobBear changed it for you',
    hex: '#2E5E4E',
  },
  asked: { label: 'Asked you', detail: 'Sent to your Inbox to decide', hex: '#E9A825' },
  filed: {
    label: 'Nothing to change',
    detail: 'Receipts, and mail not about a job',
    hex: '#3F6E8C',
  },
  unread: { label: 'Not read yet', detail: 'Waiting for the next sync', hex: '#B5B6AA' },
}

export const OUTCOMES: readonly EmailOutcome[] = ['updated', 'asked', 'filed', 'unread']
