/*
 * The demo's stand-in for the API: same shapes as the real endpoints, answered from
 * sample/data.ts in memory. The query hooks call these when isDemo() is on, so pages never
 * know which one they are talking to. Nothing here is ever sent anywhere.
 */
import { ApiError } from '../api/client'
import { countOf } from '../lib/evidence'
import { addDays, parseDay, toDay } from '../lib/calendar'
import {
  defaultNextAction,
  isTransitionAllowed,
  NEEDS_YOU,
  SCHEDULING_STATUSES,
  statusForClassification,
  undoableEvent,
} from '../lib/statusRules'
import type {
  Application,
  ApplicationContact,
  DueFollowUp,
  Mailbox,
  ConnectedMailbox,
  MailProvider,
  ApplicationCreate,
  ApplicationEmail,
  Billing,
  ApplicationFilters,
  ApplicationPage,
  ApplicationUpdate,
  CalendarAnswer,
  CalendarData,
  CalendarItem,
  CalendarQuestion,
  Company,
  Email,
  EmailActivity,
  EmailBody,
  EmailDay,
  EmailRecord,
  EmailSyncResult,
  OnboardingStatus,
  PassKind,
  PassPurchase,
  Preferences,
  PreferencesUpdate,
  PostingRead,
  Resume,
  ReviewAddRequest,
  ReviewApplyRequest,
  SourceStat,
  StatsSummary,
  StatusChangeRequest,
  StatusCheck,
  StatusEvent,
  SystemStatus,
  ImportResult,
  Renewal,
  WeeklyStats,
  Forwarding,
  Account,
  ApplicationLink,
  SentEmail,
} from '../types'
import { APPLICATION_SOURCES, APPLICATION_STATUSES } from '../types'
import {
  SAMPLE_GHOST_AFTER_DAYS,
  SAMPLE_TODAY,
  SAMPLE_TOTAL,
  sampleAgenda,
  sampleApplications,
  sampleDateQuestion,
  sampleEmailLinks,
  sampleEmails,
  sampleEvents,
  sampleFiledEmails,
  sampleSentEmails,
  sampleFunnel,
  samplePostings,
  sampleProfile,
  sampleResumeByApplication,
  sampleResumes,
  sampleStatusCounts,
  sampleWeekly,
} from './data'
import { samplePdf } from './samplePdf'

/**
 * The demo's "database". Kept in memory, so changes made in the demo survive a refetch and
 * show up on every page, and vanish on reload. Visitors can try every button safely.
 */
const DAY_MS = 24 * 60 * 60 * 1000
const PASS_DAYS: Record<PassKind, number> = { pass_30: 30, pass_90: 90 }
// The regular prices on the landing page, in cents, so the demo's history reads true.
const PASS_PRICES: Record<PassKind, number> = { pass_30: 1200, pass_90: 2900 }

// [status changed, asked you, nothing to change] per day, oldest first.
// prettier-ignore
const SAMPLE_EMAIL_DAYS: [number, number, number][] = [
  [1, 0, 2], [0, 1, 1], [2, 0, 3], [0, 0, 0], [0, 0, 1], [1, 1, 2], [3, 0, 2], [1, 0, 4],
  [0, 1, 2], [2, 0, 1], [0, 0, 1], [0, 0, 0], [1, 0, 3], [2, 1, 2], [1, 0, 5], [3, 1, 2],
  [0, 0, 3], [0, 0, 1], [0, 0, 0], [2, 1, 3], [1, 0, 2], [1, 1, 4], [2, 0, 2], [0, 1, 3],
  [0, 0, 1], [0, 0, 1], [3, 0, 3], [1, 1, 2], [2, 0, 4], [1, 1, 2],
]
// prettier-ignore
const SAMPLE_SURENESS = [
  52, 58, 61, 64, 68, 72, 72, 77, 79, 81, 83, 84, 86, 87, 88, 88, 89, 90, 91, 91, 92, 92, 93, 93,
  94, 94, 95, 95, 95, 96, 96, 96, 97, 97, 97, 98, 98, 98, 99, 99,
]
// prettier-ignore
const SAMPLE_AI_LOG: (Omit<EmailRecord, 'id' | 'received_at'> & { hoursAgo: number })[] = [
  { hoursAgo: 2, sender: 'Northwind <jobs@northwind.example>', classification: 'INTERVIEW_INVITE', confidence: 0.96, outcome: 'updated' },
  { hoursAgo: 5, sender: 'talent@halcyon.example', classification: 'OA_INVITE', confidence: 0.64, outcome: 'asked' },
  { hoursAgo: 21, sender: 'Lumen Ledger <people@lumen.example>', classification: 'CONFIRMATION', confidence: 0.98, outcome: 'filed' },
  { hoursAgo: 29, sender: 'no-reply@greenhouse-mail.example', classification: 'REJECTION', confidence: 0.93, outcome: 'updated' },
  { hoursAgo: 50, sender: 'careers@meridian.example', classification: 'INTERVIEW_INVITE', confidence: 0.58, outcome: 'asked' },
  { hoursAgo: 74, sender: 'Fernhill <offers@fernhill.example>', classification: 'OFFER', confidence: 0.94, outcome: 'updated' },
]

function daysFromNow(days: number) {
  return new Date(Date.now() + days * DAY_MS).toISOString()
}

/** A past 30-day pass; the numbers are days from today. */
function samplePurchase(id: number, bought: number, starts: number, ends: number): PassPurchase {
  return {
    id,
    kind: 'pass_30',
    days: PASS_DAYS.pass_30,
    automatic: false,
    amount: PASS_PRICES.pass_30,
    currency: 'usd',
    starts_at: daysFromNow(starts),
    ends_at: daysFromNow(ends),
    created_at: daysFromNow(bought),
    refunded_at: null,
  }
}

const whose = (applicationId: number) => {
  const app = sampleApplications.find((row) => row.id === applicationId)
  return { company: app?.company?.name ?? '', position: app?.position ?? '' }
}

const db = {
  calendar: {
    events: sampleAgenda.map(({ at, minutes, ...item }): CalendarItem => {
      // The samples are written in the visitor's own time, whatever their time zone.
      const starts = at.includes('T') ? new Date(at) : null
      return {
        ...item,
        ...whose(item.application_id),
        id: item.kind === 'FOLLOW_UP' ? null : item.id,
        day: at.slice(0, 10),
        starts_at: starts?.toISOString() ?? null,
        ends_at:
          starts && minutes ? new Date(starts.getTime() + minutes * 60_000).toISOString() : null,
        link: item.link ?? null,
      }
    }),
    questions: [
      {
        ...sampleDateQuestion,
        ...whose(sampleDateQuestion.application_id),
        starts_at: null,
        ends_at: null,
        current: null,
        cancels: false,
      },
    ] as CalendarQuestion[],
  },
  // The demo starts set up, so it opens on the dashboard; /welcome still works.
  preferences: {
    weekly_goal: sampleWeekly.goal,
    weekly_goal_chosen: true,
    ghosted_after_days: SAMPLE_GHOST_AFTER_DAYS,
    auto_update_above: 80,
    follow_up_after_days: 7,
    blocked_senders: ['alerts@jobboard.example', 'careers-newsletter.example'],
    onboarding_completed_at: '2026-10-01T09:00:00Z' as string | null,
    time_zone: null,
  },
  account: {
    email: sampleProfile.email,
    name: sampleProfile.name as string | null,
    created_at: `${sampleProfile.searching_since}T09:00:00Z`,
  },
  applications: sampleApplications.map((app): Application => {
    const posting = samplePostings[app.id]
    return {
      ...app,
      resume_id: sampleResumeByApplication[app.id] ?? null,
      posting_text: posting?.text ?? null,
      posting_saved_at: posting?.saved_at ?? null,
    }
  }),
  resumes: sampleResumes.map((row): Resume => ({
    ...row,
    size_bytes: 120_000,
    is_default: row.id === 1,
    created_at: row.updated_at,
    replies: countOf(row.response_rate, row.applications),
    interviews: countOf(row.interview_rate, row.applications),
  })),
  events: [...sampleEvents],
  emails: [...sampleEmails],
  sentEmails: [...sampleSentEmails],
  companies: uniqueCompanies(sampleApplications),
  forwardingAddress: 'u-k7m2xq9prt4h@in.jobbear.org',
  // A hosted account on its second pass, 6 days from the end: close enough that turning
  // automatic renewal on shows its notice. "Renew" adds a pass on the spot.
  trialStartedAt: daysFromNow(-91) as string | null,
  trialEndsAt: daysFromNow(-84),
  pausedAt: null as string | null,
  pausesUsed: 0,
  passEndsAt: daysFromNow(6) as string | null,
  purchases: [samplePurchase(1, -86, -84, -54), samplePurchase(2, -24, -24, 6)] as PassPurchase[],
  renewal: null as Renewal | null, // off, as for every new account
}

function uniqueCompanies(apps: Application[]): Company[] {
  const byId = new Map<number, Company>()
  for (const app of apps) if (app.company) byId.set(app.company.id, app.company)
  return [...byId.values()]
}

/** PDFs picked in the demo, by resume id. */
const demoFiles = new Map<number, File>()

function freeResumeName(wanted: string): string {
  let name = wanted
  for (let n = 2; db.resumes.some((row) => row.name === name); n++) name = `${wanted} ${n}`
  return name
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
      email_id: null,
      undoes_id: null,
    },
  ]
  return updated
}

/** Like the backend: the dates from an undone email leave the calendar and become questions. */
function questionDates(app: Application) {
  const { events, questions } = db.calendar
  const doubted = events.flatMap((item): CalendarQuestion[] =>
    item.application_id === app.id && item.id !== null && item.kind !== 'FOLLOW_UP'
      ? [
          {
            id: item.id,
            kind: item.kind,
            title: item.title,
            application_id: app.id,
            company: item.company,
            position: item.position,
            day: item.day,
            starts_at: item.starts_at,
            ends_at: item.ends_at,
            local_time: null,
            doubt: 'UNDONE',
            sender: `jobs@${app.company?.domain ?? 'company.example'}`,
            quote: null,
            current: null,
            cancels: false,
          },
        ]
      : [],
  )
  const ids = new Set(doubted.map((question) => question.id))
  db.calendar = {
    events: events.filter((item) => item.id === null || !ids.has(item.id)),
    questions: [...questions, ...doubted],
  }
}

/** Same rules as the backend's set_finished. */
function setFinished(id: number, finished: boolean) {
  const app = demoApi.application(id)
  if (!finished && app.status === 'APPLIED') {
    demoApi.updateApplication(id, { next_action: 'FINISH_APPLICATION' })
  } else if (finished && app.next_action === 'FINISH_APPLICATION') {
    demoApi.updateApplication(id, { next_action: defaultNextAction(app.status) })
  }
}

/** Same rule as the backend's services/follow_ups.py, on the day the samples were written for. */
const isNudge = (app: Application) =>
  app.next_action === 'FOLLOW_UP' || (app.status === 'APPLIED' && app.next_action === 'WAITING')

function needsTheUser(app: Application): boolean {
  if (!isNudge(app)) return NEEDS_YOU.includes(app.next_action)
  if (noContact.has(app.company_id)) return false
  const days = [app.last_activity_at, app.followed_up_at].flatMap((moment) =>
    moment ? [toDay(new Date(moment))] : [],
  )
  const last = days.sort().at(-1) ?? app.applied_at
  return toDay(addDays(parseDay(last), db.preferences.follow_up_after_days)) <= SAMPLE_TODAY
}

/** Addresses that can't get email. */
let connectedMailboxes: ConnectedMailbox[] = [
  { id: 1, provider: 'gmail', email: 'sam@mail.example' },
]

/** Addresses typed in the demo, by company. */
const savedContacts = new Map<number, string>()
/** Lumen Ledger, so the demo shows what to do without an address. */
const noAddressYet = new Set([9])
/** Companies you said have none. */
const noContact = new Set<number>()
/** What each email sent in the demo replaced, by its id, for when you remove it. */
const beforeSent = new Map<
  number,
  { followedUpAt: string | null; day?: string; title?: string | null }
>()
/** Links added in the demo, by application id. */
const addedLinks = new Map<number, ApplicationLink[]>()

export const demoApi = {
  applications(filters: ApplicationFilters): ApplicationPage {
    let rows = db.applications
    if (filters.status?.length) rows = rows.filter((app) => filters.status!.includes(app.status))
    if (filters.company_id !== undefined) {
      rows = rows.filter((app) => app.company_id === filters.company_id)
    }
    if (filters.resume_id !== undefined) {
      rows = rows.filter((app) => app.resume_id === filters.resume_id)
    }
    for (const word of filters.q?.toLowerCase().split(/\s+/).filter(Boolean) ?? []) {
      rows = rows.filter((app) =>
        `${app.position}\n${app.company?.name ?? ''}`.toLowerCase().includes(word),
      )
    }
    if (filters.needs_you) rows = rows.filter((app) => needsTheUser(app))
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

  applicationEmails(id: number): ApplicationEmail[] {
    const linked = db.emails.filter((email) => email.application_id === id)
    return [...linked, ...(sampleFiledEmails[id] ?? [])]
  },

  /** Every sample company has a made-up address, on a domain that can't get email. */
  contact(id: number): ApplicationContact {
    const { company, company_id } = demoApi.application(id)
    const domain = noAddressYet.has(company_id) ? null : company?.domain
    const typed = savedContacts.get(company_id)
    return {
      address: typed ?? (domain ? `talent@${domain}` : null),
      source: typed ? 'SAVED' : domain ? 'EMAIL' : null,
      page: null,
      none_exists: noContact.has(company_id),
    }
  },

  saveContact(id: number, address: string): ApplicationContact {
    const { company_id } = demoApi.application(id)
    savedContacts.set(company_id, address)
    noContact.delete(company_id)
    return demoApi.contact(id)
  },

  setNoContact(id: number, none: boolean): ApplicationContact {
    const { company_id } = demoApi.application(id)
    if (none) {
      noContact.add(company_id)
      db.applications = db.applications.map((app) =>
        app.company_id === company_id && app.status === 'APPLIED' && app.next_action === 'FOLLOW_UP'
          ? { ...app, next_action: 'WAITING' }
          : app,
      )
    } else noContact.delete(company_id)
    return demoApi.contact(id)
  },

  links(id: number): ApplicationLink[] {
    return [...(addedLinks.get(id) ?? []), ...(sampleEmailLinks[id] ?? [])]
  },

  addLink(id: number, { url, label }: { url: string; label: string | null }): ApplicationLink {
    const others = (addedLinks.get(id) ?? []).filter((link) => link.url !== url)
    const link = { id: Date.now(), kind: 'ADDED' as const, url, text: label, found_at: nowIso() }
    addedLinks.set(id, [link, ...others])
    return link
  },

  deleteApplication(id: number): void {
    const others = (row: { application_id: number | null }) => row.application_id !== id
    db.applications = db.applications.filter((app) => app.id !== id)
    db.events = db.events.filter(others)
    db.calendar.events = db.calendar.events.filter(others)
    db.calendar.questions = db.calendar.questions.filter(others)
    // Like the API: its emails stay, but they no longer ask about it.
    db.emails = db.emails.map((email) =>
      email.application_id === id
        ? { ...email, application_id: null, reviewed_at: email.reviewed_at ?? nowIso() }
        : email,
    )
    addedLinks.delete(id)
  },

  removeLink(id: number, linkId: number): void {
    addedLinks.set(
      id,
      (addedLinks.get(id) ?? []).filter((link) => link.id !== linkId),
    )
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

  calendar(): CalendarData {
    // Like the API: an application to finish is on today until it is done.
    const toFinish = db.applications
      .filter((app) => app.next_action === 'FINISH_APPLICATION')
      .map((app): CalendarItem => ({
        id: null,
        kind: 'APPLICATION',
        title: null,
        application_id: app.id,
        company: app.company?.name ?? '',
        position: app.position,
        day: SAMPLE_TODAY,
        starts_at: null,
        ends_at: null,
        link: null,
      }))
    // And a test you already did has no deadline any more.
    const done = new Set(
      db.applications
        .filter((app) => app.status === 'OA' && app.next_action === 'WAITING')
        .map((app) => app.id),
    )
    const events = db.calendar.events.filter(
      (item) =>
        (item.kind !== 'ASSESSMENT' || !done.has(item.application_id) || item.day < SAMPLE_TODAY) &&
        (item.kind !== 'FOLLOW_UP' ||
          !noContact.has(demoApi.application(item.application_id).company_id)),
    )
    return { ...db.calendar, events: [...toFinish, ...events] }
  },

  answerCalendar(answer: CalendarAnswer): void {
    const { events, questions } = db.calendar
    const question = questions.find((row) => row.id === answer.id)
    if (question && answer.action === 'confirm') {
      events.push({
        id: question.id,
        kind: question.kind,
        title: question.title,
        application_id: question.application_id,
        company: question.company,
        position: question.position,
        day: answer.body.day ?? question.day,
        starts_at: answer.body.starts_at ?? null,
        ends_at: null,
        link: null,
      })
    }
    db.calendar = {
      events: events.filter((row) => answer.action === 'confirm' || row.id !== answer.id),
      questions: questions.filter((row) => row.id !== answer.id),
    }
  },

  reviewQueue(): Email[] {
    return db.emails.filter((email) => email.reviewed_at === null)
  },

  emailBody(id: number): EmailBody {
    const emails = [...db.emails, ...Object.values(sampleFiledEmails).flat()]
    return { body_text: emails.find((email) => email.id === id)?.snippet ?? null }
  },

  /** A month of email for the Settings graphs, always ending today. */
  emailActivity(): EmailActivity {
    const today = Date.now()
    const days: EmailDay[] = SAMPLE_EMAIL_DAYS.map(([updated, asked, filed], index) => ({
      day: new Date(today - (SAMPLE_EMAIL_DAYS.length - 1 - index) * DAY_MS)
        .toISOString()
        .slice(0, 10),
      updated,
      asked,
      filed,
      unread: 0,
    }))
    const sum = (key: 'updated' | 'asked' | 'filed') =>
      days.reduce((total, day) => total + day[key], 0)
    const recent: EmailRecord[] = SAMPLE_AI_LOG.map((row, index) => ({
      ...row,
      id: index + 1,
      received_at: new Date(today - row.hoursAgo * 60 * 60 * 1000).toISOString(),
    }))
    return {
      days,
      received: sum('updated') + sum('asked') + sum('filed'),
      updated: sum('updated'),
      asked: sum('asked'),
      filed: sum('filed'),
      unread: 0,
      waiting: demoApi.reviewQueue().length,
      sureness: [...SAMPLE_SURENESS],
      recent,
      stored: { emails: 112, applications: SAMPLE_TOTAL, status_changes: 93 },
    }
  },

  // --- Writes (6.8). Each mirrors its endpoint's rules and errors. ---

  resumes(): Resume[] {
    return db.resumes
  },

  /** The file stays in this tab: the demo has nowhere to send it. */
  addResume(file: File): Resume {
    const resume: Resume = {
      id: nextId(db.resumes),
      name: freeResumeName(file.name.replace(/\.pdf$/i, '') || 'resume'),
      file_name: file.name,
      size_bytes: file.size,
      is_default: db.resumes.length === 0,
      created_at: nowIso(),
      updated_at: nowIso(),
      applications: 0,
      replies: 0,
      interviews: 0,
      response_rate: 0,
      interview_rate: 0,
    }
    db.resumes = [resume, ...db.resumes]
    demoFiles.set(resume.id, file)
    return resume
  },

  updateResume(id: number, changes: { name?: string; file?: File; is_default?: boolean }): Resume {
    const resume = db.resumes.find((row) => row.id === id)
    if (!resume) throw demoNotFound(`Resume with id '${id}' not found.`)
    const name = changes.name?.trim() ?? resume.name
    if (db.resumes.some((row) => row.id !== id && row.name === name)) {
      throw new ApiError(409, `You already have a version called '${name}'.`)
    }
    const updated: Resume = { ...resume, name }
    if (changes.name !== undefined || changes.file) updated.updated_at = nowIso()
    if (changes.is_default !== undefined) {
      updated.is_default = changes.is_default
      if (changes.is_default) {
        db.resumes = db.resumes.map((row) => ({ ...row, is_default: false }))
      }
    }
    if (changes.file) {
      updated.file_name = changes.file.name
      updated.size_bytes = changes.file.size
      demoFiles.set(id, changes.file)
    }
    db.resumes = db.resumes.map((row) => (row.id === id ? updated : row))
    return updated
  },

  deleteResume(id: number): void {
    db.resumes = db.resumes.filter((row) => row.id !== id)
    db.applications = db.applications.map((app) =>
      app.resume_id === id ? { ...app, resume_id: null } : app,
    )
  },

  resumeFile(id: number): Blob {
    const file = demoFiles.get(id)
    if (file) return file
    const resume = db.resumes.find((row) => row.id === id)
    if (!resume) throw demoNotFound(`Resume with id '${id}' not found.`)
    return samplePdf(sampleResumes.find((row) => row.id === id)?.name ?? '')
  },

  /** The demo calls no job site: every link it can read gives the same sample posting. */
  lookUpPosting(): PostingRead {
    const app = db.applications.find((row) => row.id === 1)
    return {
      site: 'a sample posting',
      company: app?.company?.name ?? 'Northwind Labs',
      company_id: app?.company_id ?? null,
      position: app?.position ?? 'Backend Engineer Intern',
      location: app?.location ?? null,
      remote: app?.remote ?? false,
      posting_text: samplePostings[1]?.text ?? null,
    }
  },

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
      followed_up_at: null,
      notes: body.notes ?? null,
      resume_id:
        body.resume_id === undefined
          ? (db.resumes.find((row) => row.is_default)?.id ?? null)
          : body.resume_id,
      posting_text: body.posting_text ?? null,
      posting_saved_at: body.posting_text ? nowIso() : null,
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
        email_id: null,
        undoes_id: null,
      },
    ]
    return app
  },

  updateApplication(id: number, changes: ApplicationUpdate): Application {
    const app = demoApi.application(id)
    const company =
      changes.company_id === undefined
        ? app.company
        : (db.companies.find((row) => row.id === changes.company_id) ?? app.company)
    // Like PATCH: only the keys that were sent change (an undefined value isn't "sent").
    const sent = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as ApplicationUpdate
    const updated: Application = { ...app, ...sent, company, updated_at: nowIso() }
    if ('posting_text' in sent && sent.posting_text !== app.posting_text) {
      updated.posting_saved_at = sent.posting_text ? nowIso() : null
      updated.posting_source_url = null
    }
    db.applications = db.applications.map((row) => (row.id === id ? updated : row))
    return updated
  },

  mailbox(): Mailbox {
    return {
      providers: ['gmail', 'outlook'],
      mailboxes: connectedMailboxes,
    }
  },

  /** The demo never goes to Google or Microsoft: it pretends you did. */
  connectMailbox(provider: MailProvider): Mailbox {
    const id = Math.max(0, ...connectedMailboxes.map((mailbox) => mailbox.id)) + 1
    connectedMailboxes = [
      ...connectedMailboxes,
      { id, provider, email: `sam${id}@${provider}.example` },
    ]
    return demoApi.mailbox()
  },

  disconnectMailbox(id: number): void {
    connectedMailboxes = connectedMailboxes.filter((mailbox) => mailbox.id !== id)
  },

  dueFollowUps(): DueFollowUp[] {
    return db.applications
      .filter((app) => isNudge(app) && needsTheUser(app))
      .map((app) => ({ application: app, contact: demoApi.contact(app.id), maybe_sent: null }))
  },

  sentEmails(applicationId: number | null): SentEmail[] {
    return db.sentEmails.filter(
      (sent) => applicationId === null || sent.application_id === applicationId,
    )
  },

  /** Same rule as services/mailbox.forget_sent: the reminder goes back to where it was. */
  forgetSentEmail(id: number): void {
    const sent = db.sentEmails.find((row) => row.id === id)
    const before = beforeSent.get(id)
    if (sent && before) {
      const app = db.applications.find((row) => row.id === sent.application_id)
      if (app?.followed_up_at === sent.sent_at) {
        db.applications = db.applications.map((row) =>
          row.id === app.id ? { ...row, followed_up_at: before.followedUpAt } : row,
        )
        db.calendar.events = db.calendar.events.map((item) =>
          item.application_id === app.id && item.kind === 'FOLLOW_UP' && before.day
            ? { ...item, day: before.day, title: before.title ?? null }
            : item,
        )
      }
      for (const later of demoApi.sentEmails(sent.application_id))
        if (beforeSent.get(later.id)?.followedUpAt === sent.sent_at)
          beforeSent.set(later.id, before)
      beforeSent.delete(id)
    }
    db.sentEmails = db.sentEmails.filter((sent) => sent.id !== id)
  },

  sendEmail(id: number, { to, subject }: { to: string; subject: string }): void {
    const reminder = db.calendar.events.find(
      (item) => item.application_id === id && item.kind === 'FOLLOW_UP',
    )
    const before = {
      followedUpAt: demoApi.application(id).followed_up_at,
      day: reminder?.day,
      title: reminder?.title,
    }
    const { company, position, followed_up_at } = demoApi.followedUp(id)
    const sent: SentEmail = {
      id: Math.max(0, ...db.sentEmails.map((row) => row.id)) + 1,
      application_id: id,
      company: company?.name ?? 'Unknown company',
      position,
      to,
      subject,
      sent_at: followed_up_at ?? nowIso(),
      sure: true,
      reply: null,
    }
    beforeSent.set(sent.id, before)
    db.sentEmails = [sent, ...db.sentEmails]
  },

  /** Same rules as status_rules.set_followed_up, on the demo's own calendar week. */
  followedUp(id: number): Application {
    const { next_action } = demoApi.application(id)
    const wasTheStep = next_action === 'FOLLOW_UP' || next_action === 'SEND_EMAIL'
    const updated: Application = {
      ...demoApi.application(id),
      next_action: wasTheStep ? 'WAITING' : next_action,
      followed_up_at: nowIso(),
    }
    db.applications = db.applications.map((row) => (row.id === id ? updated : row))
    const next = addDays(parseDay(SAMPLE_TODAY), db.preferences.follow_up_after_days)
    db.calendar.events = db.calendar.events.map((item) =>
      item.application_id === id && item.kind === 'FOLLOW_UP'
        ? { ...item, day: toDay(next), title: null }
        : item,
    )
    return updated
  },

  changeStatus(id: number, body: StatusChangeRequest): Application {
    return moveStatus(demoApi.application(id), body.to_status, 'MANUAL', body.note ?? null)
  },

  /** Same rules as services/status_undo. */
  undoChange(id: number, eventId: number): Application {
    const app = demoApi.application(id)
    const events = demoApi.events(id)
    const event = undoableEvent(events)
    if (!event?.from_status || event.id !== eventId) {
      throw new ApiError(409, 'Only the latest status change can be undone.')
    }
    const undone = new Set([eventId, ...events.map((row) => row.undoes_id)])
    const standing = events.filter((row) => row.undoes_id === null && !undone.has(row.id))
    const updated: Application = {
      ...app,
      status: event.from_status,
      next_action: defaultNextAction(event.from_status),
      last_activity_at:
        event.to_status === 'GHOSTED'
          ? nowIso()
          : (standing
              .map((row) => row.occurred_at)
              .sort()
              .at(-1) ?? app.last_activity_at),
      updated_at: nowIso(),
    }
    db.applications = db.applications.map((row) => (row.id === id ? updated : row))
    db.events = [
      ...db.events,
      {
        id: nextId(db.events),
        application_id: id,
        from_status: event.to_status,
        to_status: event.from_status,
        source: 'MANUAL',
        occurred_at: nowIso(),
        note: null,
        email_id: null,
        undoes_id: eventId,
      },
    ]
    if (event.source === 'EMAIL' && SCHEDULING_STATUSES.includes(event.to_status)) {
      questionDates(app)
    }
    return updated
  },

  applyEmail(id: number, body: ReviewApplyRequest): Email {
    const email = openEmail(id)
    const targetId = body.application_id ?? email.application_id
    if (targetId === null || targetId === undefined) {
      throw new ApiError(422, 'Pick the application this email belongs to.')
    }
    const app = demoApi.application(targetId)
    if (body.to_status) moveStatus(app, body.to_status, 'EMAIL')
    if (body.finished !== undefined) setFinished(app.id, body.finished)
    return closeEmail({ ...email, application_id: app.id })
  },

  addFromEmail(id: number, body: ReviewAddRequest): Email {
    const email = openEmail(id)
    const name = body.company.trim()
    const company =
      db.companies.find((row) => row.name.toLowerCase() === name.toLowerCase()) ??
      demoApi.createCompany({ name })
    const app = demoApi.createApplication({
      company_id: company.id,
      position: body.position.trim(),
      location: body.location ?? null,
      applied_at: body.applied_at ?? email.received_at.slice(0, 10),
    })
    const implied = statusForClassification(email.classification)
    if (body.finished === false) setFinished(app.id, false)
    else if (implied) moveStatus(app, implied, 'EMAIL')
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
          message: 'Ready to sort your email.',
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
        check({
          id: 'payments',
          label: 'Payments',
          state: 'ok',
          message: 'Passes and automatic renewal are on sale.',
        }),
      ],
    }
  },

  preferences(): Preferences {
    return { ...db.preferences, blocked_senders: [...db.preferences.blocked_senders] }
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
    if (body.follow_up_after_days !== undefined)
      db.preferences.follow_up_after_days = body.follow_up_after_days
    if (body.blocked_senders !== undefined) db.preferences.blocked_senders = body.blocked_senders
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
      resumes: db.resumes,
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
          detail: 'Ready to sort your email.',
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
    const clock = db.pausedAt ? new Date(db.pausedAt).getTime() : now
    const hasSeason = db.purchases.some(
      (p) => p.kind === 'pass_90' && new Date(p.ends_at).getTime() > clock,
    )
    const pausesLeft = hasSeason ? 2 - db.pausesUsed : 0
    const state = db.pausedAt
      ? 'paused'
      : passEnd > now
        ? 'pass'
        : trialEnd > now
          ? 'trial'
          : 'free'
    return {
      enabled: true,
      hosted: true,
      operator: false,
      state,
      trial_started_at: db.trialStartedAt,
      trial_ends_at: db.trialEndsAt,
      can_start_trial: state === 'free' && db.trialStartedAt === null,
      pass_ends_at: db.passEndsAt,
      access_until: new Date(Math.max(passEnd, trialEnd)).toISOString(),
      paused_at: db.pausedAt,
      pauses_left: pausesLeft,
      can_pause: state === 'pass' && pausesLeft > 0 && db.renewal?.state !== 'on',
      can_buy: true,
      founding_price: false,
      can_auto_renew: true,
      renewal: db.renewal ? { ...db.renewal } : null,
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
      automatic: false,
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

  startTrial(): Billing {
    db.trialStartedAt = nowIso()
    db.trialEndsAt = daysFromNow(7)
    return demoApi.billing()
  },

  /** Resuming moves every date after the pause later by the time spent paused. */
  setPause(paused: boolean): Billing {
    if (paused) {
      db.pausedAt = nowIso()
      db.pausesUsed += 1
    } else if (db.pausedAt && db.passEndsAt) {
      const since = db.pausedAt
      const away = Date.now() - new Date(since).getTime()
      const later = (iso: string) => new Date(new Date(iso).getTime() + away).toISOString()
      for (const purchase of db.purchases) {
        if (purchase.ends_at <= since) continue
        if (purchase.starts_at > since) purchase.starts_at = later(purchase.starts_at)
        purchase.ends_at = later(purchase.ends_at)
      }
      db.passEndsAt = later(db.passEndsAt)
      db.pausedAt = null
    }
    return demoApi.billing()
  },

  startAutoRenew(kind: PassKind): Billing {
    db.renewal = {
      kind,
      state: 'on',
      amount: PASS_PRICES[kind],
      currency: 'usd',
      next_charge_at: demoApi.billing().access_until,
    }
    return demoApi.billing()
  },

  setAutoRenew(enabled: boolean): Billing {
    if (db.renewal) db.renewal.state = enabled ? 'on' : 'canceled'
    return demoApi.billing()
  },

  /** A made-up three-row Notion file. The second run finds all three already here. */
  importNotion(dryRun: boolean): ImportResult {
    const rows = [
      { company: 'Juniper Labs', position: 'Backend Engineer Intern' },
      { company: 'Tidewater', position: 'Junior Python Developer' },
      { company: 'Fernway', position: 'Software Engineer, New Grad' },
    ]
    const fresh = rows.filter(
      (row) => !db.companies.some((company) => company.name === row.company),
    )
    if (!dryRun)
      for (const { company, position } of fresh)
        demoApi.createApplication({
          company_id: demoApi.createCompany({ name: company }).id,
          position,
          applied_at: daysFromNow(-4),
          source: 'LINKEDIN',
        })
    return {
      dry_run: dryRun,
      created: fresh.length,
      companies_created: fresh.length,
      duplicates: rows.length - fresh.length,
      filled: 0,
      skipped: 0,
      warnings: [],
    }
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
        return (b.last_activity_at ?? '').localeCompare(a.last_activity_at ?? '') || b.id - a.id
      case 'own_steps': {
        const nudge = (app: Application) =>
          Number(app.next_action === 'WAITING' || app.next_action === 'FOLLOW_UP')
        return nudge(a) - nudge(b) || compareBy('-last_activity_at')(a, b)
      }
      case 'company':
        return (a.company?.name ?? '').localeCompare(b.company?.name ?? '') || b.id - a.id
      default:
        return b.applied_at.localeCompare(a.applied_at) || b.id - a.id
    }
  }
}
