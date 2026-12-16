import { ApiError } from '../api/client'
import { errorMessage, fieldErrors } from './apiErrors'
import { emptyApplicationForm, toCreateBody, validateApplication } from './applicationForm'
import { ALLOWED_TRANSITIONS, isTransitionAllowed, statusForClassification } from './statusRules'

describe('validateApplication (mirrors ApplicationCreate)', () => {
  const valid = { ...emptyApplicationForm(), company_id: '3', position: 'Backend Engineer' }

  it('accepts a complete form', () => {
    expect(validateApplication(valid)).toEqual({})
  })

  it('needs a company and a non-blank position', () => {
    const errors = validateApplication({ ...valid, company_id: '', position: '   ' })
    expect(Object.keys(errors).sort()).toEqual(['company_id', 'position'])
  })

  it('enforces the backend max lengths', () => {
    const errors = validateApplication({
      ...valid,
      position: 'x'.repeat(301),
      location: 'y'.repeat(201),
      job_url: `https://${'z'.repeat(1000)}`,
    })
    expect(Object.keys(errors).sort()).toEqual(['job_url', 'location', 'position'])
  })

  it('wants a full link', () => {
    expect(validateApplication({ ...valid, job_url: 'jobs.example/42' }).job_url).toMatch(/https/)
  })
})

it('toCreateBody trims and sends empty optional fields as null', () => {
  expect(
    toCreateBody({
      ...emptyApplicationForm(),
      company_id: '3',
      position: '  Backend  ',
      location: ' ',
      applied_at: '2026-12-01',
    }),
  ).toMatchObject({
    company_id: 3,
    position: 'Backend',
    location: null,
    job_url: null,
    notes: null,
    applied_at: '2026-12-01',
  })
})

describe('apiErrors', () => {
  it('maps a FastAPI 422 list to field names', () => {
    const error = new ApiError(422, [
      { loc: ['body', 'position'], msg: 'String should have at most 300 characters', type: 'x' },
      { loc: ['body', 'job_url'], msg: 'Value error, bad url', type: 'y' },
    ])
    expect(fieldErrors(error)).toEqual({
      position: 'String should have at most 300 characters',
      job_url: 'bad url',
    })
  })

  it('uses the server sentence for our own errors, the fallback otherwise', () => {
    expect(errorMessage(new ApiError(422, 'Cannot move from OFFER to OA'), 'x')).toBe(
      'Cannot move from OFFER to OA',
    )
    expect(errorMessage(new ApiError(500, 'Internal Server Error'), 'Try again')).toBe(
      'Internal Server Error',
    )
    expect(errorMessage(new ApiError(500, {}), 'Try again')).toBe('Try again')
    expect(errorMessage(new TypeError('Failed to fetch'), 'x')).toMatch(/reach the server/)
  })
})

it('statusRules mirrors the backend table', () => {
  expect(isTransitionAllowed('OFFER', 'ACCEPTED')).toBe(true)
  expect(isTransitionAllowed('OFFER', 'OA')).toBe(false)
  expect(Object.keys(ALLOWED_TRANSITIONS)).toHaveLength(8)
  expect(statusForClassification('INTERVIEW_INVITE')).toBe('INTERVIEWING')
  expect(statusForClassification('CONFIRMATION')).toBeNull()
})
