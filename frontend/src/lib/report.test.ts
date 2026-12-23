import { demoApi } from '../sample/demoApi'
import { makeSource, makeSummary } from '../test/fixtures'
import { buildReport } from './report'

const summary = makeSummary({ total: 48, response_rate: 15 / 48, interview_rate: 5 / 48 })

describe('buildReport', () => {
  it('turns rates back into the counts the picture draws', () => {
    expect(buildReport(summary, [])).toMatchObject({ total: 48, replied: 15, interviewed: 5 })
  })

  it('says what gets replies when the numbers support it', () => {
    const report = buildReport(summary, [
      makeSource({ source: 'REFERRAL', applications: 12, response_rate: 9 / 12 }),
      makeSource({ source: 'LINKEDIN', applications: 19, response_rate: 3 / 19 }),
    ])
    expect(report.headline).toBe('I hear back more from referrals than from LinkedIn.')
    expect(report.detail).toBe('9 of 12 replied through referrals, 3 of 19 through LinkedIn.')
    expect(report.nextStep).toContain('referrals')
  })

  it('says "too early to tell" and what is missing', () => {
    const report = buildReport(summary, [
      makeSource({ source: 'REFERRAL', applications: 4, response_rate: 1 }),
      makeSource({ source: 'LINKEDIN', applications: 11, response_rate: 0 }),
    ])
    expect(report.headline).toBe('Too early to tell what gets me replies.')
    expect(report.nextStep).toBe(
      'Log 6 more applications through referrals, and JobBear can start comparing.',
    )
  })

  it('does not call a small gap a win', () => {
    const report = buildReport(summary, [
      makeSource({ source: 'COMPANY_SITE', applications: 14, response_rate: 3 / 14 }),
      makeSource({ source: 'LINKEDIN', applications: 21, response_rate: 8 / 21 }),
    ])
    expect(report.headline).toBe('No channel is a clear winner yet.')
  })

  it('does not say "keep going" when no channel has a single reply', () => {
    const report = buildReport(makeSummary({ total: 80, response_rate: 0, interview_rate: 0 }), [
      makeSource({ source: 'ATS', applications: 40 }),
      makeSource({ source: 'LINKEDIN', applications: 40 }),
    ])
    expect(report.nextStep).toMatch(/neither channel has a reply/i)
  })

  it('does not call a tie a gap', () => {
    const report = buildReport(summary, [
      makeSource({ source: 'ATS', applications: 12, response_rate: 3 / 12 }),
      makeSource({ source: 'LINKEDIN', applications: 12, response_rate: 3 / 12 }),
    ])
    expect(report.nextStep).toBe('Keep using both. They get replies equally often so far.')
  })

  it('never compares "Other": it is a mix, not a channel you can do more of', () => {
    const report = buildReport(summary, [
      makeSource({ source: 'OTHER', applications: 30, response_rate: 1 }),
      makeSource({ source: 'LINKEDIN', applications: 30, response_rate: 0 }),
    ])
    expect(report.headline).toBe('Too early to tell what gets me replies.')
    expect(report.nextStep).not.toMatch(/other/i)
  })

  it('holds the demo to the same rule: its sample claim is one we would make', () => {
    const report = buildReport(demoApi.summary(), demoApi.sources())
    expect(report).toMatchObject({ total: 48, replied: 15, interviewed: 5, verdict: 'clear' })
  })
})
