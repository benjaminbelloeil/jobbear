import type { ApplicationFilters } from '../types'

/*
 * Every query key in one place.
 *
 * Keys are arrays that go from general to specific, so a mutation can refresh a whole family
 * with one call: invalidating `queryKeys.applications.all` refreshes every list, every detail
 * and every timeline, because TanStack Query matches keys by prefix.
 *
 *   ['applications']                          everything about applications
 *   ['applications', 'list', {filters}]       one page of the list, per filter set
 *   ['applications', 'detail', 7]             application 7
 *   ['applications', 'detail', 7, 'events']   its status history
 */
export const queryKeys = {
  applications: {
    all: ['applications'] as const,
    lists: () => [...queryKeys.applications.all, 'list'] as const,
    list: (filters: ApplicationFilters) =>
      [...queryKeys.applications.lists(), normalizeFilters(filters)] as const,
    detail: (id: number) => [...queryKeys.applications.all, 'detail', id] as const,
    events: (id: number) => [...queryKeys.applications.detail(id), 'events'] as const,
    emails: (id: number) => [...queryKeys.applications.detail(id), 'emails'] as const,
    links: (id: number) => [...queryKeys.applications.detail(id), 'links'] as const,
    contact: (id: number) => [...queryKeys.applications.detail(id), 'contact'] as const,
  },
  calendar: {
    all: ['calendar'] as const,
  },
  followUps: {
    all: ['follow-ups'] as const,
  },
  mailbox: {
    all: ['mailbox'] as const,
  },
  sentEmails: {
    all: ['sent-emails'] as const,
    of: (applicationId: number | null) => [...queryKeys.sentEmails.all, applicationId] as const,
  },
  companies: {
    all: ['companies'] as const,
  },
  resumes: {
    all: ['resumes'] as const,
  },
  // Apart from `resumes`, so refreshing the numbers doesn't download every PDF again.
  resumeFiles: {
    one: (id: number, updatedAt: string) => ['resume-files', id, updatedAt] as const,
  },
  resumeText: {
    one: (id: number, updatedAt: string) => ['resumeText', id, updatedAt] as const,
  },
  stats: {
    all: ['stats'] as const,
    summary: () => [...queryKeys.stats.all, 'summary'] as const,
    weekly: (weeks: number) => [...queryKeys.stats.all, 'weekly', weeks] as const,
    sources: () => [...queryKeys.stats.all, 'sources'] as const,
  },
  emails: {
    all: ['emails'] as const,
    review: () => [...queryKeys.emails.all, 'review'] as const,
    body: (id: number) => [...queryKeys.emails.all, 'body', id] as const,
    activity: () => [...queryKeys.emails.all, 'activity'] as const,
  },
  forwarding: {
    all: ['forwarding'] as const,
  },
  extension: {
    all: ['extension'] as const,
    connections: () => [...queryKeys.extension.all, 'connections'] as const,
    here: () => [...queryKeys.extension.all, 'here'] as const,
  },
  billing: {
    all: ['billing'] as const,
  },
  system: {
    all: ['system'] as const,
    status: () => [...queryKeys.system.all, 'status'] as const,
  },
  // Both read the preferences row, so a preferences change refreshes both.
  account: {
    all: ['account'] as const,
  },
  preferences: {
    all: ['preferences'] as const,
    read: () => [...queryKeys.preferences.all, 'read'] as const,
    onboarding: () => [...queryKeys.preferences.all, 'onboarding'] as const,
  },
}

/**
 * The same filters always give the same key: unset values are dropped and statuses are
 * sorted, so `{status: ['OA', 'APPLIED']}` and `{status: ['APPLIED', 'OA'], page: undefined}`
 * share one cache entry instead of fetching twice.
 */
export function normalizeFilters(filters: ApplicationFilters): ApplicationFilters {
  const out: ApplicationFilters = {}
  if (filters.status?.length) out.status = [...filters.status].sort()
  if (filters.company_id !== undefined) out.company_id = filters.company_id
  if (filters.resume_id !== undefined) out.resume_id = filters.resume_id
  const q = filters.q?.trim().replace(/\s+/g, ' ')
  if (q) out.q = q
  if (filters.needs_you) out.needs_you = true
  if (filters.applied_from) out.applied_from = filters.applied_from
  if (filters.applied_to) out.applied_to = filters.applied_to
  if (filters.sort) out.sort = filters.sort
  if (filters.page !== undefined) out.page = filters.page
  if (filters.page_size !== undefined) out.page_size = filters.page_size
  return out
}
