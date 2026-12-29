import type { Application, Email, Resume, SourceStat, StatsSummary } from '../types'

/** A realistic application, overridable field by field. */
export function makeApplication(overrides: Partial<Application> = {}): Application {
  return {
    id: 1,
    company_id: 1,
    company: {
      id: 1,
      name: 'Acme Corp',
      domain: 'acme.example',
      website: null,
      location: null,
      created_at: '2026-11-01T00:00:00Z',
    },
    position: 'Backend Engineer',
    job_url: null,
    source: 'ATS',
    location: null,
    remote: false,
    status: 'APPLIED',
    next_action: 'FOLLOW_UP',
    applied_at: '2026-12-01',
    last_activity_at: '2026-12-01T09:00:00Z',
    followed_up_at: null,
    notes: null,
    resume_id: null,
    created_at: '2026-12-01T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
    ...overrides,
  }
}

export function makeSummary(overrides: Partial<StatsSummary> = {}): StatsSummary {
  return {
    total: 10,
    by_status: {
      APPLIED: 5,
      OA: 2,
      INTERVIEWING: 1,
      OFFER: 0,
      ACCEPTED: 0,
      REJECTED: 2,
      GHOSTED: 0,
      WITHDRAWN: 0,
    },
    response_rate: 0.5,
    oa_rate: 0.3,
    interview_rate: 0.1,
    avg_days_to_first_response: 4.25,
    ...overrides,
  }
}

export function makeSource(overrides: Partial<SourceStat> = {}): SourceStat {
  return { source: 'ATS', applications: 0, response_rate: 0, interview_rate: 0, ...overrides }
}

export function makeEmail(overrides: Partial<Email> = {}): Email {
  return {
    id: 1,
    application_id: null,
    message_id: '<m1@example>',
    sender: 'talent@acme.example',
    subject: 'Your application',
    snippet: 'Thanks for applying.',
    received_at: '2026-12-10T10:00:00Z',
    classification: 'OA_INVITE',
    confidence: 0.6,
    company_guess: null,
    position_guess: null,
    location_guess: null,
    reviewed_at: null,
    processed_at: '2026-12-10T10:01:00Z',
    ...overrides,
  }
}

export function makeResume(overrides: Partial<Resume> = {}): Resume {
  return {
    id: 1,
    name: 'Backend',
    file_name: 'backend.pdf',
    size_bytes: 1000,
    is_default: false,
    created_at: '2026-12-01T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
    applications: 0,
    replies: 0,
    interviews: 0,
    response_rate: 0,
    interview_rate: 0,
    ...overrides,
  }
}
