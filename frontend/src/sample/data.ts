// SAMPLE DATA: fictional companies and numbers so every screen can be designed and demoed
// before the API works. Real pages import from here only until their TODO(me) queries
// replace it. Delete an export once nothing imports it.
import type { SourceFunnelRow } from '../components/charts/SourceFunnel'
import type { StatusCount } from '../components/charts/StatusBreakdown'
import type { Metric } from '../components/MetricStrip'
import type {
  Application,
  ApplicationStatus,
  CalendarItem,
  Email,
  ApplicationEmail,
  ApplicationLink,
  SentEmail,
  StatusEvent,
  WeeklyStats,
} from '../types'

export const sampleMetrics: Metric[] = [
  { label: 'Response rate', value: '31%', hint: '15 of 48 heard back' },
  { label: 'Applications', value: 48, hint: '+4 this week' },
  { label: 'Reached an OA', value: '19%', hint: '9 of 48' },
  { label: 'Reached interview', value: '10%', hint: '5 of 48' },
  { label: 'Days to first reply', value: '6.5', hint: 'median 5' },
]

/** The Monday `weeksAgo` weeks back, as an ISO date, so the demo's chart always ends today. */
function mondayOf(weeksAgo: number): string {
  const day = new Date()
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7) - weeksAgo * 7)
  return day.toISOString().slice(0, 10)
}

export const sampleWeekly: WeeklyStats = {
  goal: 8,
  weeks: [3, 6, 2, 5, 9, 7, 11, 4, 8, 4].map((applications, index, all) => ({
    week_start: mondayOf(all.length - 1 - index),
    applications,
    goal: 8,
  })),
}

/** This week's goals, shown in the sidebar and set in Settings → Goals. */
export interface SampleGoal {
  id: string
  label: string
  done: number
  target: number
}

// TODO(me): applications and follow-ups can be counted from status_events for the current
//   week; referral asks are ticked off by hand (or dropped) once goals are stored per user.
export const sampleGoals: SampleGoal[] = [
  { id: 'applications', label: 'Applications', done: 4, target: 8 },
  { id: 'follow-ups', label: 'Follow-ups', done: 2, target: 3 },
  { id: 'referrals', label: 'Referral asks', done: 2, target: 2 },
]

export const sampleStatusCounts: StatusCount[] = [
  { status: 'APPLIED', count: 21 },
  { status: 'OA', count: 6 },
  { status: 'INTERVIEWING', count: 4 },
  { status: 'OFFER', count: 1 },
  { status: 'REJECTED', count: 9 },
  { status: 'GHOSTED', count: 7 },
]

// Referrals against LinkedIn is a gap big enough for lib/evidence.ts to call (checked in
// report.test.ts); the two small channels show the "too few" hint.
export const sampleFunnel: SourceFunnelRow[] = [
  { source: 'REFERRAL', applications: 12, response_rate: 0.75, interview_rate: 0.25 },
  { source: 'COMPANY_SITE', applications: 8, response_rate: 0.25, interview_rate: 0.13 },
  { source: 'LINKEDIN', applications: 19, response_rate: 0.16, interview_rate: 0.05 },
  { source: 'ATS', applications: 9, response_rate: 0.11, interview_rate: 0 },
]

/** Plain-language findings. In the real app these would come from the stats service. */
export const sampleInsights = [
  {
    id: 'referrals',
    headline: 'You hear back more from referrals than from LinkedIn.',
    detail: '9 of 12 replied through referrals, 3 of 19 through LinkedIn.',
  },
  {
    id: 'volume',
    headline: 'Your best weeks were also your highest-volume weeks.',
    detail: 'The 3 weeks you hit your goal produced 9 of your 15 replies.',
  },
  {
    id: 'speed',
    headline: 'Replies arrive within 8 days, or usually not at all.',
    detail: '13 of 15 replies came in the first 8 days after applying.',
  },
]

const company = (id: number, name: string, domain: string) => ({
  id,
  name,
  domain,
  website: `https://${domain}`,
  location: null,
  created_at: '2026-07-20T00:00:00Z',
})

type Row = [
  id: number,
  company: string,
  domain: string,
  position: string,
  source: Application['source'],
  status: ApplicationStatus,
  next: Application['next_action'],
  applied: string,
  lastActivity: string | null,
  location: string | null,
  remote: boolean,
]

// prettier-ignore
const ROWS: Row[] = [
  [1, 'Northwind Labs', 'northwind.example', 'Backend Engineer Intern', 'REFERRAL', 'INTERVIEWING', 'PREPARE_INTERVIEW', '2026-09-12', '2026-09-30T14:20:00Z', 'Zürich', false],
  [2, 'Halcyon Data', 'halcyon.example', 'Software Engineer, New Grad', 'LINKEDIN', 'OA', 'PREPARE_OA', '2026-09-18', '2026-10-02T08:12:00Z', null, true],
  [3, 'Quarry & Co', 'quarry.example', 'Platform Engineer', 'ATS', 'GHOSTED', 'NONE', '2026-08-20', null, 'Berlin', false],
  [4, 'Brightline', 'brightline.example', 'Full-stack Developer', 'COMPANY_SITE', 'REJECTED', 'NONE', '2026-09-02', '2026-09-15T08:00:00Z', 'Remote', true],
  [5, 'Fernhill Robotics', 'fernhill.example', 'Software Engineer Intern', 'REFERRAL', 'OFFER', 'DECIDE', '2026-08-28', '2026-10-01T16:45:00Z', 'Lausanne', false],
  [6, 'Tidepool', 'tidepool.example', 'Junior Backend Developer', 'LINKEDIN', 'APPLIED', 'FOLLOW_UP', '2026-09-17', null, 'Remote', true],
  [7, 'Cobalt Health', 'cobalt.example', 'Python Developer', 'ATS', 'APPLIED', 'FINISH_APPLICATION', '2026-09-25', null, 'Basel', false],
  [8, 'Meridian Maps', 'meridian.example', 'Data Engineer Intern', 'COMPANY_SITE', 'INTERVIEWING', 'PREPARE_INTERVIEW', '2026-09-09', '2026-10-03T10:00:00Z', 'Geneva', false],
  [9, 'Lumen Ledger', 'lumen.example', 'API Engineer', 'LINKEDIN', 'APPLIED', 'FOLLOW_UP', '2026-09-15', null, 'Remote', true],
  [10, 'Saffron Studio', 'saffron.example', 'Frontend Developer', 'ATS', 'REJECTED', 'NONE', '2026-09-05', '2026-09-19T09:30:00Z', 'Lyon', false],
  [11, 'Granite Cloud', 'granite.example', 'Site Reliability Intern', 'COMPANY_SITE', 'APPLIED', 'WAITING', '2026-09-29', null, 'Zürich', false],
  [12, 'Orchard AI', 'orchard.example', 'ML Platform Engineer', 'LINKEDIN', 'WITHDRAWN', 'NONE', '2026-08-30', '2026-09-08T12:00:00Z', 'Remote', true],
]

export const sampleApplications: Application[] = ROWS.map(
  ([id, name, domain, position, source, status, next, applied, last, location, remote]) => ({
    id,
    company_id: id,
    company: company(id, name, domain),
    position,
    job_url: `https://${domain}/careers/${id}`,
    source,
    location,
    remote,
    status,
    next_action: next,
    applied_at: applied,
    last_activity_at: last,
    followed_up_at: null,
    notes:
      id === 1
        ? 'Referred by Lea (met at the HackZurich booth). Team works on the payments API; ask about their on-call rotation.'
        : null,
    resume_id: null, // demoApi adds it, from sampleResumeByApplication
    created_at: `${applied}T09:00:00Z`,
    updated_at: last ?? `${applied}T09:00:00Z`,
  }),
)

export const SAMPLE_TOTAL = 48

/** Applications grouped for the board view. Grouping real data is your TODO(me). */
export const sampleBoard: { status: ApplicationStatus; applications: Application[] }[] = (
  ['APPLIED', 'OA', 'INTERVIEWING', 'OFFER', 'REJECTED', 'GHOSTED'] as ApplicationStatus[]
).map((status) => ({
  status,
  applications: sampleApplications.filter((app) => app.status === status),
}))

export type NeedsYouTone = 'honey' | 'pine' | 'heather' | 'berry' | 'bark'

/** What to do next, soonest first. The real list would come from next_action + dates. */
export const sampleNeedsYou: {
  id: number
  applicationId: number
  action: string
  who: string
  what: string
  when: string
  tone: NeedsYouTone
  writeEmail?: boolean
}[] = [
  {
    id: 5,
    applicationId: 7,
    action: 'Finish application',
    who: 'Cobalt Health',
    what: 'Python Developer',
    when: 'Today',
    tone: 'berry',
  },
  {
    id: 1,
    applicationId: 1,
    action: 'Prepare for interview',
    who: 'Northwind Labs',
    what: 'technical screen, 45 min',
    when: 'Tue 6 Oct, 14:00',
    tone: 'honey',
  },
  {
    id: 2,
    applicationId: 2,
    action: 'Finish online assessment',
    who: 'Halcyon Data',
    what: '90-minute coding test',
    when: 'Due Wed 7 Oct',
    tone: 'heather',
  },
  {
    id: 3,
    applicationId: 5,
    action: 'Decide on offer',
    who: 'Fernhill Robotics',
    what: 'offer expires in 5 days',
    when: 'Fri 9 Oct',
    tone: 'pine',
  },
  {
    id: 4,
    applicationId: 6,
    action: 'Follow up',
    who: 'Tidepool',
    what: 'no reply in 17 days',
    when: 'Today',
    tone: 'bark',
    writeEmail: true,
  },
]

/** Applications still in APPLIED with no reply, and how long they've been quiet. */
export const sampleGoingQuiet = [
  { applicationId: 9, company: 'Lumen Ledger', position: 'API Engineer', daysQuiet: 19 },
  { applicationId: 6, company: 'Tidepool', position: 'Junior Backend Developer', daysQuiet: 17 },
  { applicationId: 7, company: 'Cobalt Health', position: 'Python Developer', daysQuiet: 9 },
  {
    applicationId: 11,
    company: 'Granite Cloud',
    position: 'Site Reliability Intern',
    daysQuiet: 5,
  },
]

export const SAMPLE_GHOST_AFTER_DAYS = 21

export const sampleEvents: StatusEvent[] = [
  {
    id: 1,
    application_id: 1,
    from_status: null,
    to_status: 'APPLIED',
    source: 'MANUAL',
    occurred_at: '2026-09-12T09:00:00Z',
    note: 'Applied through Lea’s referral link.',
    email_id: null,
    undoes_id: null,
  },
  {
    id: 2,
    application_id: 1,
    from_status: 'APPLIED',
    to_status: 'OA',
    source: 'EMAIL',
    occurred_at: '2026-09-20T11:05:00Z',
    note: 'Assessment invite from talent@northwind.example.',
    email_id: 8,
    undoes_id: null,
  },
  {
    id: 3,
    application_id: 1,
    from_status: 'OA',
    to_status: 'INTERVIEWING',
    source: 'EMAIL',
    occurred_at: '2026-09-30T14:20:00Z',
    note: 'Recruiter invited you to a 45-minute technical screen.',
    email_id: 9,
    undoes_id: null,
  },
]

export const sampleEmails: Email[] = [
  {
    id: 13,
    application_id: null,
    message_id: 'sample-3',
    sender: 'careers@meridian.example',
    subject: 'Meridian Maps: scheduling your interview',
    snippet:
      'Hi! The team enjoyed your application. Could you share a few time slots next week for a 30-minute call with our data platform lead?',
    received_at: '2026-10-03T10:00:00Z',
    classification: 'INTERVIEW_INVITE',
    confidence: 0.58,
    company_guess: 'Meridian Maps',
    position_guess: null,
    location_guess: null,
    reviewed_at: null,
    processed_at: '2026-10-03T10:02:00Z',
  },
  {
    id: 11,
    application_id: null,
    message_id: 'sample-1',
    sender: 'talent@halcyon.example',
    subject: 'Next steps for your Software Engineer application',
    snippet:
      'Thanks for applying. We would like to invite you to complete a 90-minute coding assessment on our platform within the next five days.',
    received_at: '2026-10-02T08:12:00Z',
    classification: 'OA_INVITE',
    confidence: 0.64,
    company_guess: 'Halcyon Data',
    position_guess: 'Software Engineer',
    location_guess: null,
    reviewed_at: null,
    processed_at: '2026-10-02T08:15:00Z',
  },
  {
    id: 12,
    application_id: null,
    message_id: 'sample-2',
    sender: 'no-reply@greenhouse-mail.example',
    subject: 'An update on your application',
    snippet:
      'We appreciate your interest. After careful review we have decided to move forward with other candidates whose experience more closely matches.',
    received_at: '2026-10-01T17:40:00Z',
    classification: 'REJECTION',
    confidence: 0.72,
    company_guess: null,
    position_guess: null,
    location_guess: null,
    reviewed_at: null,
    processed_at: '2026-10-01T17:45:00Z',
  },
]

/** Emails already filed with an application (the ones above still wait in the Inbox). */
export const sampleFiledEmails: Record<number, ApplicationEmail[]> = {
  1: [
    {
      id: 9,
      message_id: '<filed-9@northwind.example>',
      sender: 'Northwind Talent <talent@northwind.example>',
      subject: 'Your technical screen with Northwind',
      snippet:
        'Hi! Nice work on the assessment. We would like to invite you to a 45-minute technical screen with two engineers from the team. Pick a time that suits you.',
      received_at: '2026-09-30T14:20:00Z',
      classification: 'INTERVIEW_INVITE',
    },
    {
      id: 8,
      message_id: '<filed-8@northwind.example>',
      sender: 'Northwind Talent <talent@northwind.example>',
      subject: 'Next steps for your application',
      snippet:
        'Thanks for applying. The next step is a 90-minute online assessment. Please finish it within seven days.',
      received_at: '2026-09-20T11:05:00Z',
      classification: 'OA_INVITE',
    },
  ],
}

/** Emails sent from here: one that was answered, one still waiting. */
export const sampleSentEmails: SentEmail[] = [
  {
    id: 2,
    application_id: 11,
    company: 'Granite Cloud',
    position: 'Site Reliability Intern',
    to: 'talent@granite.example',
    subject: 'Following up: Site Reliability Intern application',
    sent_at: '2026-10-02T10:40:00Z',
    sure: true,
    reply: null,
  },
  {
    id: 1,
    application_id: 1,
    company: 'Northwind Labs',
    position: 'Backend Engineer Intern',
    to: 'talent@northwind.example',
    subject: 'Following up: Backend Engineer Intern application',
    sent_at: '2026-09-28T09:10:00Z',
    sure: true,
    reply: {
      email_id: 9,
      application_id: 1,
      sender: 'Northwind Talent <talent@northwind.example>',
      received_at: '2026-09-30T14:20:00Z',
    },
  },
]

// --- Resume versions, saved postings and keyword match (that last one has no backend yet)

export interface SampleResume {
  id: number
  name: string
  file_name: string
  updated_at: string
  applications: number
  /** 0–1 */
  response_rate: number
  /** 0–1 */
  interview_rate: number
}

// prettier-ignore
export const sampleResumes: SampleResume[] = [
  { id: 1, name: 'Backend v3', file_name: 'backend-v3.pdf', updated_at: '2026-09-10', applications: 21, response_rate: 0.38, interview_rate: 0.14 },
  { id: 2, name: 'Backend v2', file_name: 'backend-v2.pdf', updated_at: '2026-08-14', applications: 14, response_rate: 0.21, interview_rate: 0.07 },
  { id: 3, name: 'Full-stack', file_name: 'fullstack.pdf', updated_at: '2026-08-20', applications: 9, response_rate: 0.22, interview_rate: 0.11 },
  { id: 4, name: 'Data and ML', file_name: 'data-ml.pdf', updated_at: '2026-09-01', applications: 4, response_rate: 0.25, interview_rate: 0 },
]

/** Which resume went out with each sample application, by application id. */
// prettier-ignore
export const sampleResumeByApplication: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 3, 5: 1, 6: 2, 7: 1, 8: 4, 9: 1, 10: 3, 11: 1, 12: 4,
}

/** The posting text saved with an application, by application id. */
export const samplePostings: Record<number, { saved_at: string; text: string }> = {
  1: {
    saved_at: '2026-09-12',
    text: `Northwind Labs builds the payments API behind 2,000 online shops. As a Backend Engineer Intern you'll join the payments team for six months and ship to production from week two.

What you'll do
- Build and maintain REST APIs in Python (FastAPI)
- Design PostgreSQL schemas and write the migrations
- Write tests with pytest and keep CI/CD green
- Help move our event pipeline to Kafka

What we're looking for
- Python and SQL you can show us (projects count)
- Some experience with Docker
- Curiosity about Kubernetes and distributed systems
- Clear written communication in English`,
  },
}

/** Links found in recruiter emails, newest first, by application id. */
export const sampleEmailLinks: Record<number, ApplicationLink[]> = {
  7: [
    {
      kind: 'APPLICATION',
      url: 'https://apply.cobalt.example/profile',
      sender: 'jobs@cobalt.example',
      found_at: '2026-09-25T10:15:00Z',
    },
  ],
  1: [
    {
      kind: 'SCHEDULING',
      url: 'https://cal.example/northwind/tech-screen',
      sender: 'talent@northwind.example',
      found_at: '2026-09-30T14:20:00Z',
    },
    {
      kind: 'OTHER',
      url: 'https://northwind.example/careers/interview-guide',
      sender: 'talent@northwind.example',
      found_at: '2026-09-30T14:20:00Z',
    },
    {
      kind: 'ASSESSMENT',
      url: 'https://assess.codeforge.example/northwind/7f3k',
      sender: 'talent@northwind.example',
      found_at: '2026-09-20T11:05:00Z',
    },
  ],
}

/** "Today" for the sample calendar, so the agenda groups the same way on every visit. */
export const SAMPLE_TODAY = '2026-10-05'

export interface SampleAgendaItem {
  id: number
  application_id: number
  kind: CalendarItem['kind']
  title: string
  /** Local date and time, "YYYY-MM-DDTHH:mm"; no time means it's due that day. */
  at: string
  minutes?: number
  link?: string
}

/** Interviews, assessment deadlines, decisions and follow-ups, from emails and next steps. */
// prettier-ignore
export const sampleAgenda: SampleAgendaItem[] = [
  { id: 1, application_id: 6, kind: 'FOLLOW_UP', title: 'Follow up: no reply in 17 days', at: '2026-10-05' },
  { id: 2, application_id: 1, kind: 'INTERVIEW', title: 'Technical screen', at: '2026-10-06T14:00', minutes: 45, link: 'https://cal.example/northwind/tech-screen' },
  { id: 3, application_id: 2, kind: 'ASSESSMENT', title: 'Online assessment due', at: '2026-10-07T23:59' },
  { id: 4, application_id: 5, kind: 'DECISION', title: 'Offer expires', at: '2026-10-09' },
  { id: 5, application_id: 8, kind: 'INTERVIEW', title: 'Call with the data platform lead', at: '2026-10-12T10:00', minutes: 30 },
  { id: 6, application_id: 9, kind: 'FOLLOW_UP', title: 'Follow up: three weeks quiet', at: '2026-10-15' },
  { id: 7, application_id: 11, kind: 'FOLLOW_UP', title: 'Follow up: two weeks quiet', at: '2026-10-21' },
]

/** One date the demo isn't sure about, to show how JobBear asks. */
export const sampleDateQuestion = {
  id: 8,
  application_id: 1,
  kind: 'INTERVIEW',
  title: 'Meet the team',
  day: '2026-10-08',
  local_time: '15:30:00',
  doubt: 'NO_TIME_ZONE',
  sender: 'talent@northwind.example',
  quote: 'We would love for you to meet the team on Thursday, October 8 at 3:30 PM',
} as const

/** The signed-in person and what they are looking for (Profile page). Fictional. */
export const sampleProfile = {
  name: 'Sam Keller',
  email: 'sam@example.com',
  searching_since: '2026-07-27',
  roles: ['Backend Engineer', 'Platform Engineer', 'Python Developer'],
  locations: ['Zürich', 'Basel', 'Remote'],
  work_styles: ['Hybrid', 'Remote'],
}
