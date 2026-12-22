/*
 * The demo's stand-in for the API: same shapes as the real endpoints, answered from
 * sample/data.ts in memory. The query hooks call these when isDemo() is on, so pages never
 * know which one they are talking to. Nothing here is ever sent anywhere.
 */
import { ApiError } from '../api/client'
import { defaultNextAction, isTransitionAllowed } from '../lib/statusRules'
import type {
  Application,
  ApplicationCreate,
  Billing,
  ApplicationFilters,
  ApplicationPage,
  Company,
  Email,
  EmailSyncResult,
  OnboardingStatus,
  PassKind,
  PassPurchase,
  Preferences,
  PreferencesUpdate,
  ReviewApplyRequest,
  SourceStat,
  StatsSummary,
  StatusChangeRequest,
  StatusCheck,
  StatusEvent,
  SystemStatus,
  WeeklyStats,
  Forwarding,
  Account,
} from '../types'
import { APPLICATION_SOURCES, APPLICATION_STATUSES } from '../types'
import {
  SAMPLE_GHOST_AFTER_DAYS,
  SAMPLE_TOTAL,
  sampleApplications,
  sampleEmails,
  sampleEvents,
  sampleFunnel,
  sampleProfile,
  sampleStatusCounts,
  sampleWeekly,
} from './data'

/**
 * The demo's "database". Kept in memory, so changes made in the demo survive a refetch and
 * show up on every page, and vanish on reload. Visitors can try every button safely.
 */
const DAY_MS = 24 * 60 * 60 * 1000
const PASS_DAYS: Record<PassKind, number> = { pass_30: 30, pass_90: 90 }
// The regular prices on the landing page, in cents, so the demo's history reads true.
const PASS_PRICES: Record<PassKind, number> = { pass_30: 1200, pass_90: 2900 }

const db = {
  // The demo starts set up, so it opens on the dashboard; /welcome still works.
  preferences: {
    weekly_goal: sampleWeekly.goal,
    weekly_goal_chosen: true,
    ghosted_after_days: SAMPLE_GHOST_AFTER_DAYS,
    auto_update_above: 80,
    onboarding_completed_at: '2026-10-01T09:00:00Z' as string | null,
  },
  account: {
    email: sampleProfile.email,
    name: sampleProfile.name as string | null,
    created_at: `${sampleProfile.searching_since}T09:00:00Z`,
  },
  applications: [...sampleApplications],
  events: [...sampleEvents],
  emails: [...sampleEmails],
  companies: uniqueCompanies(sampleApplications),
  forwardingAddress: 'u-k7m2xq9prt4h@in.jobbear.org',
  // A hosted account five days into its seven-day trial. "Buy" adds a pass on the spot.
  trialEndsAt: new Date(Date.now() + 2 * DAY_MS).toISOString(),
  passEndsAt: null as string | null,
  purchases: [] as PassPurchase[],
}

function uniqueCompanies(apps: Application[]): Company[] {
  const byId = new Map<number, Company>()
  for (const app of apps) if (app.company) byId.set(app.company.id, app.company)
  return [...byId.values()]
}

const nextId = (rows: { id: number }[]) => Math.max(0, ...rows.map((row) => row.id)) + 1
const nowIso = () => new Date().toISOString()

// Same alphabet as the backend's tokens (models/user.py): no 0/o or 1/l look-alikes.
const TOKEN_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
const randomToken = () =>
  Array.from({ length: 12 }, () => TOKEN_ALPHABET[Math.floor(Math.random() * 32)]).join('')

/** Same checks and message as services/status_rules.change_status. */
function moveStatus(
  app: Application,
  to: StatusChangeRequest['to_status'],
  source: StatusEvent['source'],
  note: string | null = null,
): Application {
  if (!isTransitionAllowed(app.status, to)) {
    throw new ApiError(422, `Cannot move from ${app.status} to ${to}`)
  }
  const updated: Application = {
    ...app,
    status: to,
    next_action: defaultNextAction(to),
    last_activity_at: nowIso(),
    updated_at: nowIso(),
  }
  db.applications = db.applications.map((row) => (row.id === app.id ? updated : row))
  db.events = [
    ...db.events,
    {
      id: nextId(db.events),
      application_id: app.id,
      from_status: app.status,
      to_status: to,
      source,
      occurred_at: nowIso(),
      note,
    },
  ]
  return updated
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
    return [...db.companies].sort((a, b) => a.name.localeCompare(b.name))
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
    // The goal line follows the goal saved in onboarding or settings, like the API.
    const goal = db.preferences.weekly_goal
    return { ...sampleWeekly, goal, weeks: sampleWeekly.weeks.map((week) => ({ ...week, goal })) }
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

  // --- Writes (6.8). Each mirrors its endpoint's rules and errors. ---

  createCompany(body: { name: string }): Company {
    const name = body.name.trim()
    if (db.companies.some((company) => company.name.toLowerCase() === name.toLowerCase())) {
      throw new ApiError(409, `Company with name '${name}' already exists.`)
    }
    const company: Company = {
      id: nextId(db.companies),
      name,
      domain: null,
      website: null,
      location: null,
      created_at: nowIso(),
    }
    db.companies = [...db.companies, company]
    return company
  },

  createApplication(body: ApplicationCreate): Application {
    const company = db.companies.find((row) => row.id === body.company_id)
    if (!company) throw new ApiError(404, `Company with id '${body.company_id}' not found.`)
    const app: Application = {
      id: nextId(db.applications),
      company_id: company.id,
      company,
      position: body.position,
      job_url: body.job_url ?? null,
      source: body.source ?? 'ATS',
      location: body.location ?? null,
      remote: body.remote ?? false,
      status: 'APPLIED',
      next_action: defaultNextAction('APPLIED'),
      applied_at: body.applied_at,
      last_activity_at: nowIso(),
      notes: body.notes ?? null,
      created_at: nowIso(),
      updated_at: nowIso(),
    }
    db.applications = [app, ...db.applications]
    db.events = [
      ...db.events,
      {
        id: nextId(db.events),
        application_id: app.id,
        from_status: null,
        to_status: 'APPLIED',
        source: 'MANUAL',
        occurred_at: nowIso(),
        note: null,
      },
    ]
    return app
  },

  updateApplication(id: number, changes: Partial<ApplicationCreate>): Application {
    const app = demoApi.application(id)
    const company =
      changes.company_id === undefined
        ? app.company
        : (db.companies.find((row) => row.id === changes.company_id) ?? app.company)
    // Like PATCH: only the keys that were sent change (an undefined value isn't "sent").
    const sent = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Partial<ApplicationCreate>
    const updated: Application = { ...app, ...sent, company, updated_at: nowIso() }
    db.applications = db.applications.map((row) => (row.id === id ? updated : row))
    return updated
  },

  changeStatus(id: number, body: StatusChangeRequest): Application {
    return moveStatus(demoApi.application(id), body.to_status, 'MANUAL', body.note ?? null)
  },

  applyEmail(id: number, body: ReviewApplyRequest): Email {
    const email = openEmail(id)
    const targetId = body.application_id ?? email.application_id
    if (targetId === null || targetId === undefined) {
      throw new ApiError(422, 'Pick the application this email belongs to.')
    }
    const app = demoApi.application(targetId)
    if (body.to_status) moveStatus(app, body.to_status, 'EMAIL')
    return closeEmail({ ...email, application_id: app.id })
  },

  dismissEmail(id: number): Email {
    return closeEmail(openEmail(id))
  },

  sync(): EmailSyncResult {
    // The demo has no mailbox: a sync finds nothing new.
    return {
      processed: 0,
      matched: 0,
      auto_updated: 0,
      needs_review: 0,
      errors: 0,
      stopped_early: false,
    }
  },

  systemStatus(): SystemStatus {
    // The demo's own health: sample data, so email and sync read as a healthy setup.
    const waiting = demoApi.reviewQueue().length
    const check = (c: Omit<StatusCheck, 'fix'> & { fix?: string }): StatusCheck => ({
      fix: null,
      ...c,
    })
    return {
      checked_at: nowIso(),
      checks: [
        check({ id: 'database', label: 'Database', state: 'ok', message: 'Connected.' }),
        check({
          id: 'ai',
          label: 'AI model',
          state: 'ok',
          message: 'Gemini key is set. Use “Test AI” to make one real call.',
        }),
        check({
          id: 'email',
          label: 'Email connection',
          state: 'ok',
          message: 'Gmail connected, read-only.',
        }),
        check({
          id: 'last_email',
          label: 'Last email',
          state: 'ok',
          message: 'Newest email arrived 2 hours ago.',
        }),
        check({
          id: 'last_sync',
          label: 'Last sync',
          state: 'ok',
          message: '12 minutes ago: 4 processed, 1 updated, 1 for review.',
        }),
        waiting
          ? check({
              id: 'review',
              label: 'Review queue',
              state: 'warning',
              message: `${waiting} ${waiting === 1 ? 'email waits' : 'emails wait'} for a decision.`,
              fix: 'Open the Inbox to link or dismiss them.',
            })
          : check({
              id: 'review',
              label: 'Review queue',
              state: 'ok',
              message: 'Nothing waiting for you.',
            }),
        check({
          id: 'scheduler',
          label: 'Automatic sync',
          state: 'ok',
          message: 'On, every 60 minutes.',
        }),
      ],
    }
  },

  preferences(): Preferences {
    return { ...db.preferences }
  },

  updatePreferences(body: PreferencesUpdate): Preferences {
    if (body.weekly_goal !== undefined) {
      db.preferences.weekly_goal = body.weekly_goal
      db.preferences.weekly_goal_chosen = true
    }
    if (body.ghosted_after_days !== undefined)
      db.preferences.ghosted_after_days = body.ghosted_after_days
    if (body.auto_update_above !== undefined)
      db.preferences.auto_update_above = body.auto_update_above
    if (body.onboarding_completed === true) {
      db.preferences.onboarding_completed_at ??= nowIso()
    } else if (body.onboarding_completed === false) {
      db.preferences.onboarding_completed_at = null
    }
    return demoApi.preferences()
  },

  account(): Account {
    return { ...db.account }
  },

  updateAccount(name: string | null): Account {
    db.account.name = name
    return demoApi.account()
  },

  exportData() {
    return {
      account: demoApi.account(),
      preferences: demoApi.preferences(),
      companies: db.companies,
      applications: db.applications,
      status_events: db.events,
      emails: db.emails,
    }
  },

  onboarding(): OnboardingStatus {
    const apps = db.applications.length
    const emails = db.emails.length
    const goal = db.preferences.weekly_goal_chosen ? db.preferences.weekly_goal : null
    return {
      completed_at: db.preferences.onboarding_completed_at,
      items: [
        {
          id: 'email',
          label: 'Connect your email',
          done: emails > 0,
          detail: `${emails} ${emails === 1 ? 'email' : 'emails'} received.`,
          // Like the hosted app: email comes in through the personal forwarding address.
          action: 'forwarding',
        },
        {
          id: 'ai',
          label: 'AI can sort your emails',
          done: true,
          detail: 'Gemini key is set. Use “Test AI” to make one real call.',
        },
        {
          id: 'applications',
          label: 'Add your applications',
          done: apps > 0,
          detail: apps
            ? `${apps} ${apps === 1 ? 'application' : 'applications'} tracked.`
            : 'None yet.',
        },
        {
          id: 'goal',
          label: 'Set a weekly goal',
          done: goal !== null,
          detail: goal !== null ? `${goal} applications a week.` : 'Not set yet.',
        },
      ],
    }
  },

  forwarding(): Forwarding {
    // A finished setup: the address works and an email came in two hours ago.
    return {
      enabled: true,
      address: db.forwardingAddress,
      confirmation: null,
      last_email_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    }
  },

  rotateForwarding(): Forwarding {
    db.forwardingAddress = `u-${randomToken()}@in.jobbear.org`
    return demoApi.forwarding()
  },

  billing(): Billing {
    const passEnd = db.passEndsAt ? new Date(db.passEndsAt).getTime() : 0
    const trialEnd = new Date(db.trialEndsAt).getTime()
    const now = Date.now()
    return {
      enabled: true,
      hosted: true,
      operator: false,
      state: passEnd > now ? 'pass' : trialEnd > now ? 'trial' : 'expired',
      trial_ends_at: db.trialEndsAt,
      pass_ends_at: db.passEndsAt,
      access_until: new Date(Math.max(passEnd, trialEnd)).toISOString(),
      can_buy: true,
      purchases: [...db.purchases].reverse(),
    }
  },

  /** Like the webhook: the pass's days go on top of whatever access is left. */
  buyPass(kind: PassKind): Billing {
    const start = Math.max(Date.now(), new Date(demoApi.billing().access_until).getTime())
    const end = new Date(start + PASS_DAYS[kind] * DAY_MS).toISOString()
    db.purchases.push({
      id: db.purchases.length + 1,
      kind,
      days: PASS_DAYS[kind],
      amount: PASS_PRICES[kind],
      currency: 'usd',
      starts_at: new Date(start).toISOString(),
      ends_at: end,
      created_at: nowIso(),
      refunded_at: null,
    })
    db.passEndsAt = end
    return demoApi.billing()
  },

  aiTest(): StatusCheck {
    return {
      id: 'ai',
      label: 'AI model',
      state: 'ok',
      message: 'Test call worked: sorted the test email right (98% sure).',
      fix: null,
    }
  },
}

function openEmail(id: number): Email {
  const email = db.emails.find((row) => row.id === id)
  if (!email) throw new ApiError(404, `Email with id '${id}' not found.`)
  if (email.reviewed_at) throw new ApiError(409, 'This email was already reviewed.')
  return email
}

function closeEmail(email: Email): Email {
  const closed = { ...email, reviewed_at: nowIso() }
  db.emails = db.emails.map((row) => (row.id === email.id ? closed : row))
  return closed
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
