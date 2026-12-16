/*
 * The demo's stand-in for the API: same shapes as the real endpoints, answered from
 * sample/data.ts in memory. The query hooks call these when isDemo() is on, so pages never
 * know which one they are talking to. Nothing here is ever sent anywhere.
 */
import { ApiError } from '../api/client'
import type {
  Application,
  ApplicationFilters,
  ApplicationPage,
  Company,
  Email,
  SourceStat,
  StatsSummary,
  StatusEvent,
  WeeklyStats,
} from '../types'
import { APPLICATION_SOURCES, APPLICATION_STATUSES } from '../types'
import {
  SAMPLE_TOTAL,
  sampleApplications,
  sampleEmails,
  sampleEvents,
  sampleFunnel,
  sampleStatusCounts,
  sampleWeekly,
} from './data'

/** The demo's "database". Kept in memory so the demo's own edits (6.8) survive a refetch. */
const db = {
  applications: [...sampleApplications],
  events: [...sampleEvents],
  emails: [...sampleEmails],
}

export const demoApi = {
  applications(filters: ApplicationFilters): ApplicationPage {
    let rows = db.applications
    if (filters.status?.length) rows = rows.filter((app) => filters.status!.includes(app.status))
    if (filters.company_id !== undefined) {
      rows = rows.filter((app) => app.company_id === filters.company_id)
    }
    if (filters.applied_from) rows = rows.filter((app) => app.applied_at >= filters.applied_from!)
    if (filters.applied_to) rows = rows.filter((app) => app.applied_at <= filters.applied_to!)
    rows = [...rows].sort(compareBy(filters.sort ?? '-applied_at'))
    const page = filters.page ?? 1
    const pageSize = filters.page_size ?? 25
    return {
      items: rows.slice((page - 1) * pageSize, page * pageSize),
      total: rows.length,
      page,
      page_size: pageSize,
    }
  },

  application(id: number): Application {
    const app = db.applications.find((row) => row.id === id)
    if (!app) throw demoNotFound(`Application with id '${id}' not found.`)
    return app
  },

  events(id: number): StatusEvent[] {
    demoApi.application(id)
    return db.events.filter((event) => event.application_id === id)
  },

  companies(): Company[] {
    const byId = new Map<number, Company>()
    for (const app of db.applications) if (app.company) byId.set(app.company.id, app.company)
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
  },

  // The sample stats describe a longer history (48 applications) than the 12 sample rows,
  // so the dashboard looks lived-in. They are fixed numbers, not computed from the rows.
  summary(): StatsSummary {
    const byStatus = Object.fromEntries(
      APPLICATION_STATUSES.map((status) => [status, 0]),
    ) as StatsSummary['by_status']
    for (const { status, count } of sampleStatusCounts) byStatus[status] = count
    return {
      total: SAMPLE_TOTAL,
      by_status: byStatus,
      response_rate: 0.31,
      oa_rate: 0.19,
      interview_rate: 0.1,
      avg_days_to_first_response: 6.5,
    }
  },

  weekly(): WeeklyStats {
    return sampleWeekly
  },

  sources(): SourceStat[] {
    // Like the API: every source, even with no applications.
    return APPLICATION_SOURCES.map(
      (source) =>
        sampleFunnel.find((row) => row.source === source) ?? {
          source,
          applications: 0,
          response_rate: 0,
          interview_rate: 0,
        },
    )
  },

  reviewQueue(): Email[] {
    return db.emails.filter((email) => email.reviewed_at === null)
  },
}

/** The same error the real client throws, so pages handle a demo 404 like a real one. */
function demoNotFound(detail: string) {
  return new ApiError(404, detail)
}

function compareBy(sort: NonNullable<ApplicationFilters['sort']>) {
  return (a: Application, b: Application): number => {
    switch (sort) {
      case 'applied_at':
        return a.applied_at.localeCompare(b.applied_at) || a.id - b.id
      case '-last_activity_at':
        return (b.last_activity_at ?? '').localeCompare(a.last_activity_at ?? '') || a.id - b.id
      case 'company':
        return (a.company?.name ?? '').localeCompare(b.company?.name ?? '') || a.id - b.id
      default:
        return b.applied_at.localeCompare(a.applied_at) || a.id - b.id
    }
  }
}
