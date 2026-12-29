import type { ApplicationStatus, EmailClassification, NextAction, StatusEvent } from '../types'

/**
 * Mirror of backend/app/services/status_rules.py ALLOWED_TRANSITIONS: which statuses an
 * application can move to from where it is. The frontend uses it only to offer sensible
 * choices; the backend still checks every change and answers 422 if one isn't allowed, and
 * that message is what the user sees. Keep the two tables in sync.
 */
export const ALLOWED_TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  APPLIED: ['OA', 'INTERVIEWING', 'REJECTED', 'GHOSTED', 'WITHDRAWN', 'OFFER'],
  OA: ['INTERVIEWING', 'REJECTED', 'GHOSTED', 'WITHDRAWN', 'OA', 'OFFER'],
  INTERVIEWING: ['OFFER', 'REJECTED', 'GHOSTED', 'WITHDRAWN', 'INTERVIEWING'],
  OFFER: ['ACCEPTED', 'REJECTED', 'GHOSTED', 'WITHDRAWN'],
  REJECTED: ['GHOSTED', 'WITHDRAWN', 'OFFER', 'INTERVIEWING', 'OA'],
  GHOSTED: ['OA', 'INTERVIEWING', 'REJECTED', 'WITHDRAWN'],
  ACCEPTED: ['OA', 'OFFER', 'INTERVIEWING', 'WITHDRAWN'],
  WITHDRAWN: ['OA', 'INTERVIEWING', 'GHOSTED', 'REJECTED'],
}

export function isTransitionAllowed(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}

/**
 * Mirror of the backend's status_for_classification: the status an email's label suggests.
 * Confirmations and "other" suggest none (applying them only links the email).
 */
export function statusForClassification(
  classification: EmailClassification | null,
): ApplicationStatus | null {
  switch (classification) {
    case 'REJECTION':
      return 'REJECTED'
    case 'OA_INVITE':
      return 'OA'
    case 'INTERVIEW_INVITE':
      return 'INTERVIEWING'
    case 'OFFER':
      return 'OFFER'
    default:
      return null
  }
}

/** Mirror of the backend's default_next_action: what a status asks of you next. */
export function defaultNextAction(status: ApplicationStatus): NextAction {
  switch (status) {
    case 'APPLIED':
      return 'WAITING'
    case 'OA':
      return 'PREPARE_OA'
    case 'INTERVIEWING':
      return 'PREPARE_INTERVIEW'
    case 'OFFER':
      return 'DECIDE'
    default:
      return 'NONE'
  }
}

/**
 * The change that put the application where it is now: the latest that is neither undone nor an
 * undo itself. By id, the order changes were applied in: an email's change is dated when the
 * email came, so it may not be the last one in the list.
 */
export function currentEvent(events: StatusEvent[]): StatusEvent | undefined {
  const undone = new Set(events.map((event) => event.undoes_id))
  return events
    .filter((event) => event.undoes_id === null && !undone.has(event.id))
    .reduce<StatusEvent | undefined>((a, b) => (a && a.id > b.id ? a : b), undefined)
}

/** Mirror of the backend's services/status_undo: the one change that can be undone now. */
export function undoableEvent(events: StatusEvent[]): StatusEvent | undefined {
  const latest = currentEvent(events)
  // The first event is how the application started: nothing to go back to.
  return latest?.from_status ? latest : undefined
}

/** Statuses whose emails can put a date on the calendar (backend: calendar.KIND_BY_STATUS). */
export const SCHEDULING_STATUSES: readonly ApplicationStatus[] = ['OA', 'INTERVIEWING', 'OFFER']

/** Mirror of the backend's NEEDS_YOU: the steps you take, not the ones you wait for. */
export const NEEDS_YOU: readonly NextAction[] = [
  'FINISH_APPLICATION',
  'PREPARE_OA',
  'PREPARE_INTERVIEW',
  'DECIDE',
  'FOLLOW_UP',
  'SEND_EMAIL',
]
