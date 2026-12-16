import { ApiError } from '../api/client'

/*
 * Reading FastAPI errors.
 *
 * FastAPI answers a failed request with `{"detail": ...}`, in one of two shapes:
 *   - our own HTTPException: detail is a string ("Cannot move from OFFER to OA")
 *   - Pydantic validation (422): detail is a list, one entry per bad field:
 *       [{"loc": ["body", "position"], "msg": "String should have at least 1 character", ...}]
 */

interface ValidationIssue {
  loc: (string | number)[]
  msg: string
}

function isValidationList(detail: unknown): detail is ValidationIssue[] {
  return (
    Array.isArray(detail) &&
    detail.every(
      (item) => typeof item === 'object' && item !== null && 'loc' in item && 'msg' in item,
    )
  )
}

/**
 * Field errors from a 422, keyed by field name ("position", "job_url"), so the form can put
 * each one next to its input. `loc` starts with where the value was ("body", "query"); the
 * field is the next part. Only the first message per field is kept.
 */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || error.status !== 422 || !isValidationList(error.detail)) {
    return {}
  }
  const out: Record<string, string> = {}
  for (const issue of error.detail) {
    const field = issue.loc.length > 1 ? String(issue.loc[1]) : String(issue.loc[0] ?? '')
    if (field && !(field in out)) out[field] = issue.msg.replace(/^Value error, /, '')
  }
  return out
}

/**
 * One sentence for the user. The server's own message when it wrote one (it says exactly what
 * went wrong, e.g. "Cannot move from OFFER to OA"), otherwise the caller's fallback.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (typeof error.detail === 'string' && error.detail.trim()) return error.detail
    if (error.status === 422 && isValidationList(error.detail)) {
      return 'Some fields need fixing.'
    }
    return fallback
  }
  // fetch itself failed: no connection, or the API isn't running.
  return 'Can’t reach the server. Check your connection and try again.'
}

/** True when the API answered with this status. */
export function hasStatus(error: unknown, status: number): boolean {
  return error instanceof ApiError && error.status === status
}
