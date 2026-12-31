// Mirrors backend/app/models/enums.py and app/schemas. Keep them in sync.

export const APPLICATION_STATUSES = [
  'APPLIED',
  'OA',
  'INTERVIEWING',
  'OFFER',
  'ACCEPTED',
  'REJECTED',
  'GHOSTED',
  'WITHDRAWN',
] as const
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number]

export type NextAction =
  | 'FOLLOW_UP'
  | 'WAITING'
  | 'PREPARE_OA'
  | 'PREPARE_INTERVIEW'
  | 'SEND_EMAIL'
  | 'DECIDE'
  /** Started but not sent, or the company still needs something for it, like a profile. */
  | 'FINISH_APPLICATION'
  | 'NONE'

export const APPLICATION_SOURCES = ['ATS', 'REFERRAL', 'LINKEDIN', 'COMPANY_SITE', 'OTHER'] as const
export type ApplicationSource = (typeof APPLICATION_SOURCES)[number]

export type EmailClassification =
  'REJECTION' | 'OA_INVITE' | 'INTERVIEW_INVITE' | 'OFFER' | 'CONFIRMATION' | 'OTHER'

export type EventSource = 'MANUAL' | 'EMAIL' | 'SYSTEM'

export interface Company {
  id: number
  name: string
  domain: string | null
  website: string | null
  location: string | null
  created_at: string
}

export interface Application {
  id: number
  company_id: number
  company: Company | null
  position: string
  job_url: string | null
  source: ApplicationSource
  location: string | null
  remote: boolean
  status: ApplicationStatus
  next_action: NextAction
  /** Plain date, "YYYY-MM-DD" (Python `date`). */
  applied_at: string
  last_activity_at: string | null
  /** When you last wrote to the company. The next reminder counts from here. */
  followed_up_at: string | null
  notes: string | null
  /** The resume version that was sent, if recorded. */
  resume_id: number | null
  /** The job description. Only on one application (GET /applications/{id}), not in lists. */
  posting_text?: string | null
  posting_saved_at?: string | null
  /** The job on the company's own job board that JobBear took the description from. */
  posting_source_url?: string | null
  created_at: string
  updated_at: string
}

/** GET /resumes: one version, and how the applications sent with it did. */
export interface Resume {
  id: number
  name: string
  file_name: string
  size_bytes: number
  /** New applications get this version unless you pick another. At most one. */
  is_default: boolean
  created_at: string
  updated_at: string
  applications: number
  replies: number
  interviews: number
  /** 0–1 */
  response_rate: number
  /** 0–1 */
  interview_rate: number
}

export interface ApplicationPage {
  items: Application[]
  total: number
  page: number
  page_size: number
}

export interface StatusEvent {
  id: number
  application_id: number
  from_status: ApplicationStatus | null
  to_status: ApplicationStatus
  source: EventSource
  occurred_at: string
  note: string | null
  /** The email that caused the change: one of the application's emails. */
  email_id: number | null
  /** Set on an undo: the id of the change it takes back. */
  undoes_id: number | null
}

export interface StatsSummary {
  total: number
  /** Always all 8 statuses; a status nobody is in is 0. */
  by_status: Record<ApplicationStatus, number>
  response_rate: number
  oa_rate: number
  interview_rate: number
  avg_days_to_first_response: number | null
}

export interface WeeklyStat {
  /** Monday of the ISO week, "YYYY-MM-DD". */
  week_start: string
  applications: number
  goal: number
}

export interface WeeklyStats {
  /** Oldest first, including weeks with zero applications. */
  weeks: WeeklyStat[]
  goal: number
}

/** GET /stats/sources: one row per source, all 5 sources always present. */
export interface SourceStat {
  source: ApplicationSource
  applications: number
  /** 0–1. */
  response_rate: number
  /** 0–1. */
  interview_rate: number
}

/** POST /auth/magic-link: the same answer whether or not an email went out. */
export interface MagicLinkSent {
  sent: boolean
  /** How this server delivers links: by email, or printed in its log (self-hosting). */
  delivery: 'email' | 'log'
}

/** GET /auth/methods: ways to sign in besides the email link. */
export interface SignInMethods {
  google: boolean
}

/** POST /auth/google/start (auth/googleSignIn.ts says what `flow` is for). */
export interface GoogleStart {
  url: string
  flow: string
}

/** GET /auth/me: who is signed in. */
export interface Me {
  id: number
  email: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
}

/** One of an application's emails. Its text comes from GET /emails/{id}/body. */
export type ApplicationEmail = Pick<
  Email,
  'id' | 'message_id' | 'sender' | 'subject' | 'snippet' | 'received_at' | 'classification'
> & {
  /** The mailbox it was forwarded from, when that is known: the original is there. */
  forwarded_from?: 'gmail' | 'outlook' | null
}

/** GET /sent-emails: an email sent from JobBear, and the first answer to it that JobBear got. */
export interface SentEmail {
  id: number
  application_id: number
  company: string
  position: string
  to: string
  subject: string
  sent_at: string
  /** False: the provider never answered, so it may not have gone out. */
  sure: boolean
  /** Without an application, the reply waits in the Inbox. */
  reply: {
    email_id: number
    application_id: number | null
    sender: string
    received_at: string
  } | null
}

export interface Email {
  id: number
  application_id: number | null
  message_id: string
  sender: string
  subject: string
  snippet: string | null
  received_at: string
  classification: EmailClassification | null
  confidence: number | null
  /** What the AI read in the email, to fill in a new application. */
  company_guess: string | null
  position_guess: string | null
  location_guess: string | null
  reviewed_at: string | null
  processed_at: string | null
  /** Inbox only: the email says the application was started but not sent yet. */
  unfinished?: boolean
  /** Inbox only: where to finish it, when the email makes that clear. */
  finish_url?: string | null
  /** Inbox only: the application it seems to be about, saved under another company’s name. */
  suggested_application_id?: number | null
}

/** GET /emails/{id}/body. Null for old emails stored without their text. */
export interface EmailBody {
  body_text: string | null
}

/**
 * Where an email ended up. updated: the AI changed a status by itself. asked: it needed you.
 * filed: read, nothing to change. unread: waiting for the next sync.
 */
export type EmailOutcome = 'updated' | 'asked' | 'filed' | 'unread'

export type EmailDay = { day: string } & Record<EmailOutcome, number>

export interface EmailRecord {
  id: number
  sender: string
  received_at: string
  classification: EmailClassification | null
  confidence: number | null
  outcome: EmailOutcome
}

/** GET /emails/activity: the last 30 days (UTC), oldest first, empty days included. */
export type EmailActivity = {
  days: EmailDay[]
  received: number
  /** In the Inbox right now, whenever they arrived. */
  waiting: number
  /** Whole percents, one per email that could change a status. */
  sureness: number[]
  recent: EmailRecord[]
  /** Rows kept for this account, all time. */
  stored: { emails: number; applications: number; status_changes: number }
} & Record<EmailOutcome, number>

export interface EmailSyncResult {
  /** New emails fetched from Gmail first (0 when Gmail is off). */
  fetched?: number
  processed: number
  matched: number
  /** Applications added from a confirmation email. */
  created?: number
  auto_updated: number
  needs_review: number
  errors: number
  stopped_early: boolean
  /** Emails left waiting because this account reached its daily AI limit. */
  over_limit?: number
  /** Why fetching from Gmail failed (e.g. the login expired); stored emails still synced. */
  fetch_error?: string | null
}

/** ok: working. warning: needs a look. error: broken (see fix). off: switched off on purpose. */
export type CheckState = 'ok' | 'warning' | 'error' | 'off'

/** One row of GET /system/status. */
export interface StatusCheck {
  id: string
  label: string
  state: CheckState
  message: string
  fix: string | null
}

export interface SystemStatus {
  checked_at: string
  checks: StatusCheck[]
}

/** Gmail's forwarding confirmation, caught when it reached the user's address (6.8e). */
export interface ForwardingConfirmation {
  code: string | null
  link: string
  received_at: string
}

/** GET /forwarding: the signed-in user's private forwarding address. */
export interface Forwarding {
  /** False on a server without INBOUND_EMAIL_DOMAIN (single-user self-host). */
  enabled: boolean
  address: string | null
  confirmation: ForwardingConfirmation | null
  /** Newest email in the account, however it arrived: the "it works" signal. */
  last_email_at: string | null
}

export type ApplicationSort =
  '-applied_at' | 'applied_at' | '-last_activity_at' | 'company' | 'own_steps'

/** Query parameters of GET /applications. Every field is optional; unset means "all". */
export interface ApplicationFilters {
  status?: ApplicationStatus[]
  company_id?: number
  resume_id?: number
  /** Only those whose next step is the user's. */
  needs_you?: boolean
  /** Words to find in the position or the company's name. */
  q?: string
  /** Inclusive, "YYYY-MM-DD". */
  applied_from?: string
  applied_to?: string
  sort?: ApplicationSort
  page?: number
  /** 1–100, default 25. */
  page_size?: number
}

/** Body of POST /applications (ApplicationCreate). */
/** POST /postings/lookup */
export interface PostingRead {
  site: string
  company: string
  /** Set when you already have this company. */
  company_id: number | null
  position: string
  location: string | null
  remote: boolean
  posting_text: string | null
}

export interface ApplicationCreate {
  company_id: number
  /** 1–300 characters. */
  position: string
  /** Up to 1000 characters. */
  job_url?: string | null
  source?: ApplicationSource
  /** Up to 200 characters. */
  location?: string | null
  remote?: boolean
  applied_at: string
  notes?: string | null
  /** Left out: your default version. null: not recorded. */
  resume_id?: number | null
  /** Up to 30,000 characters. */
  posting_text?: string | null
}

/** Body of PATCH /applications/{id}: only what changes. */
export type ApplicationUpdate = Partial<ApplicationCreate> & { next_action?: NextAction }

/** Body of POST /applications/{id}/status. */
export interface StatusChangeRequest {
  to_status: ApplicationStatus
  note?: string | null
}

/** Body of POST /emails/{id}/apply. */
export interface ReviewApplyRequest {
  application_id?: number | null
  to_status?: ApplicationStatus | null
  /** For an email that says the application isn't finished. */
  finished?: boolean
}

/** Body of POST /emails/{id}/application. */
export interface ReviewAddRequest {
  company: string
  position: string
  location?: string | null
  applied_at?: string | null
  /** For an email that says the application isn't finished. */
  finished?: boolean
}

/** GET/PATCH /preferences: the user's in-app choices. */
export interface Preferences {
  /** The goal in effect: the user's choice, or the server default. */
  weekly_goal: number
  /** False while weekly_goal is only the server default. */
  weekly_goal_chosen: boolean
  /** Days of silence before an application counts as ghosted. */
  ghosted_after_days: number
  /** Percent: how sure the AI must be to change a status by itself. */
  auto_update_above: number
  /** Quiet days before the dashboard suggests a follow-up. */
  follow_up_after_days: number
  /** Addresses and domains JobBear drops without reading. */
  blocked_senders: string[]
  onboarding_completed_at: string | null
  /** IANA name, e.g. "America/Mexico_City". null until a browser has told the server. */
  time_zone: string | null
}

export interface PreferencesUpdate {
  weekly_goal?: number
  ghosted_after_days?: number
  auto_update_above?: number
  follow_up_after_days?: number
  /** The whole list, not one entry to add. */
  blocked_senders?: string[]
  /** true = finished or skipped setup; false = run it again. */
  onboarding_completed?: boolean
  time_zone?: string
}

/** GET /account. */
export interface Account {
  email: string
  /** null until the user gives one. */
  name: string | null
  created_at: string
}

/** One row of the setup checklist, computed from real state on the server. */
export interface OnboardingItem {
  id: 'email' | 'ai' | 'applications' | 'goal'
  label: string
  done: boolean
  detail: string
  /**
   * Email item only: the way in that works on this server. "sync" = Gmail is on,
   * "forwarding" = a personal forwarding address exists, "connect" = no way in yet.
   */
  action?: 'sync' | 'forwarding' | 'connect' | null
}

export interface OnboardingStatus {
  completed_at: string | null
  items: OnboardingItem[]
}

/** POST /import/notion: what an import did, or would do (dry_run). */
export interface ImportResult {
  dry_run: boolean
  created: number
  companies_created: number
  duplicates: number
  /** Of the duplicates: existing applications that got empty details filled in. */
  filled: number
  skipped: number
  warnings: { row: number; message: string }[]
}

/**
 * What the account may use. Tracking by hand is always free; JobBear reads email only on
 * `trial`, `pass` and `unlimited` (billing is off, or this is the owner).
 */
export type AccessState = 'unlimited' | 'trial' | 'pass' | 'paused' | 'free'
export type PassKind = 'pass_30' | 'pass_90'

export interface PassPurchase {
  id: number
  kind: PassKind
  days: number
  /** Charged by automatic renewal, not bought by hand. */
  automatic: boolean
  /** Smallest currency unit (cents), as the payment provider charged it. */
  amount: number
  currency: string
  starts_at: string
  ends_at: string
  created_at: string
  refunded_at: string | null
}

/** GET /applications/{id}/contact: who to write to, and how JobBear knows. */
export interface ApplicationContact {
  address: string | null
  /** SAVED: the user typed it. */
  source: 'EMAIL' | 'SAVED' | 'POSTING' | 'WEBSITE' | null
  /** The page of the company's website that has it. */
  page: string | null
  /** You said they have no address, so no follow-up is due there. Missing: an API from before. */
  none_exists?: boolean
}

export type MailProvider = 'gmail' | 'outlook' | 'icloud' | 'yahoo'

/** One mailbox you connected. */
export interface ConnectedMailbox {
  id: number
  provider: MailProvider
  email: string
}

/** GET /mailbox: what you can send from. */
export interface Mailbox {
  /** What this server can send from. Empty: nothing, so it opens drafts instead. */
  providers: MailProvider[]
  /** The mailboxes you connected, oldest first. */
  mailboxes: ConnectedMailbox[]
}

/** GET /follow-ups: one whose day has come, with who to write to. */
export interface DueFollowUp {
  application: Application
  contact: ApplicationContact
  /** An earlier try got no answer from the provider, so it may be in your Sent folder already: its id. */
  maybe_sent: number | null
}

/** POST /applications/{id}/send-email: an email you confirmed. */
export interface OutgoingEmail {
  request_key: string
  to: string
  subject: string
  body: string
  resume_id: number | null
  follow_up: boolean
  /** The earlier email the user was told about, and wants a new one after. */
  after_email: number | null
  /** The mailbox named when they confirmed. Refused if it isn't connected anymore. */
  mailbox: { provider: MailProvider; email: string } | null
}

/** GET /applications/{id}/links: a useful link found in one of the application's emails. */
export interface ApplicationLink {
  /** ADDED: one the user put there. The others come from emails, or are the job posting. */
  kind: 'APPLICATION' | 'ASSESSMENT' | 'SCHEDULING' | 'POSTING' | 'OTHER' | 'ADDED'
  url: string
  /** The user's name for it, or the words the email put on it (the sender wrote those). */
  text?: string | null
  /** Only on a link from an email. */
  sender?: string | null
  found_at?: string | null
  /** Only on the user's own links, which they can remove. */
  id?: number | null
}

/** Something on the calendar. `starts_at` when the time is known, else only `day`. */
export interface CalendarItem {
  /**
   * null when it is worked out, not stored, so it can't be removed: a follow-up, or an
   * application to finish that has no deadline.
   */
  id: number | null
  kind: 'INTERVIEW' | 'ASSESSMENT' | 'DECISION' | 'APPLICATION' | 'FOLLOW_UP'
  /** The invite's own words, written by the sender: only ever shown as plain text. */
  title: string | null
  application_id: number
  company: string
  position: string
  day: string
  /** For an assessment, a decision or an unfinished application, when it is due. */
  starts_at: string | null
  ends_at: string | null
  /** The call, the test or the application to finish. */
  link: string | null
}

/** A date from an email that JobBear isn't sure about, so it asks. */
export interface CalendarQuestion {
  id: number
  kind: 'INTERVIEW' | 'ASSESSMENT' | 'DECISION' | 'APPLICATION'
  title: string | null
  application_id: number
  company: string
  position: string
  day: string
  starts_at: string | null
  ends_at: string | null
  /** "14:00:00" as the email wrote it, when it doesn't say in which time zone. */
  local_time: string | null
  doubt:
    | 'UNKNOWN_SENDER'
    | 'NO_TIME_ZONE'
    | 'UNCLEAR_DAY'
    | 'SEVERAL'
    | 'PAST'
    | 'DIFFERENT_TIME'
    | 'UNDONE'
  sender: string
  quote: string | null
  /** Set when this would change an event on the calendar: what it says now. */
  current: { day: string; starts_at: string | null } | null
  /** It would call that event off. */
  cancels: boolean
}

export interface CalendarData {
  events: CalendarItem[]
  questions: CalendarQuestion[]
}

/** The answer to a question, or a removal. Nothing in `body` = the date is right as it is. */
export type CalendarAnswer =
  | { id: number; action: 'confirm'; body: { day?: string; starts_at?: string } }
  | { id: number; action: 'dismiss' }

/** Automatic renewal once it was turned on. null in Billing = off, how everyone starts. */
export interface Renewal {
  kind: PassKind
  /** canceled: no more charges, can be turned back on until the period ends. */
  state: 'on' | 'canceled' | 'payment_failed'
  /** Listed price per charge, in cents. Tax is added on top only in TAX_ADDED_IN. */
  amount: number
  currency: string
  next_charge_at: string | null
}

/** GET /billing: trial or pass, when access ends, and past purchases. */
export interface Billing {
  enabled: boolean
  /** Run for other people (jobbear.org): the AI and settings are the operator's, not .env. */
  hosted: boolean
  /** This account runs the server: anyone when self-hosting, else only the owner. */
  operator: boolean
  state: AccessState
  /** null = the 7 free days of email were never started. */
  trial_started_at: string | null
  trial_ends_at: string
  can_start_trial: boolean
  pass_ends_at: string | null
  /** The later of the trial and pass ends: email reading stops after this. */
  access_until: string
  /** While paused, the days kept are access_until - paused_at. */
  paused_at: string | null
  /** Pauses left on the Season Pass; 0 without one. */
  pauses_left: number
  can_pause: boolean
  /** Passes are on sale on this server. */
  can_buy: boolean
  /** This account's next pass sells at the founding price (first 50 buyers, first pass). */
  founding_price: boolean
  /** Automatic renewal can be turned on here. */
  can_auto_renew: boolean
  renewal: Renewal | null
  purchases: PassPurchase[]
}
