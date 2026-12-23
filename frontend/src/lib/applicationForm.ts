import type { ApplicationCreate, ApplicationSource } from '../types'

/** The New application form, as the inputs hold it (strings, before cleaning up). */
export interface ApplicationFormValues {
  company_id: string
  position: string
  job_url: string
  location: string
  remote: boolean
  source: ApplicationSource
  applied_at: string
  notes: string
  /** A resume id, '' for none, or null until you choose (then the default is used). */
  resume_id: string | null
  posting_text: string
}

export type ApplicationFormErrors = Partial<Record<keyof ApplicationFormValues, string>>

/** Limits copied from backend/app/schemas/application.py (ApplicationBase). */
export const LIMITS = { position: 300, job_url: 1000, location: 200, posting_text: 30_000 } as const

/** Today's local calendar day as "YYYY-MM-DD" (the default "Applied on"). */
export function todayKey(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function emptyApplicationForm(): ApplicationFormValues {
  return {
    company_id: '',
    position: '',
    job_url: '',
    location: '',
    remote: false,
    source: 'ATS',
    applied_at: todayKey(),
    notes: '',
    resume_id: null,
    posting_text: '',
  }
}

/** Said, not enforced with maxLength: that would cut the end off a paste without a word. */
export function postingProblem(text: string): string | undefined {
  return text.trim().length > LIMITS.posting_text
    ? `Keep it under ${LIMITS.posting_text.toLocaleString()} characters. Paste only the job description.`
    : undefined
}

/**
 * The same rules ApplicationCreate enforces, checked before sending so the user hears about
 * them at once. The server still checks everything; its 422 answers land in the same places.
 */
export function validateApplication(values: ApplicationFormValues): ApplicationFormErrors {
  const errors: ApplicationFormErrors = {}
  if (!values.company_id) errors.company_id = 'Choose the company, or add it.'
  const position = values.position.trim()
  if (!position) errors.position = 'Enter the position you applied for.'
  else if (position.length > LIMITS.position) {
    errors.position = `Keep it under ${LIMITS.position} characters.`
  }
  const url = values.job_url.trim()
  if (url.length > LIMITS.job_url) errors.job_url = `Keep it under ${LIMITS.job_url} characters.`
  else if (url && !/^https?:\/\/\S+$/i.test(url)) {
    errors.job_url = 'Paste the full link, starting with https://'
  }
  if (values.location.trim().length > LIMITS.location) {
    errors.location = `Keep it under ${LIMITS.location} characters.`
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.applied_at))
    errors.applied_at = 'Pick the day you applied.'
  const posting = postingProblem(values.posting_text)
  if (posting) errors.posting_text = posting
  return errors
}

/** The request body: trimmed, and empty optional fields sent as null rather than "". */
export function toCreateBody(values: ApplicationFormValues): ApplicationCreate {
  const orNull = (value: string) => value.trim() || null
  return {
    company_id: Number(values.company_id),
    position: values.position.trim(),
    job_url: orNull(values.job_url),
    source: values.source,
    location: orNull(values.location),
    remote: values.remote,
    applied_at: values.applied_at,
    notes: orNull(values.notes),
    // Left out, the server records the default version.
    resume_id:
      values.resume_id === null ? undefined : values.resume_id ? Number(values.resume_id) : null,
    posting_text: orNull(values.posting_text),
  }
}
