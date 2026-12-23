import type { ApplicationStatus, EmailClassification, NextAction } from '../types'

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
