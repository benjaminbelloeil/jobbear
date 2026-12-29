import { makeApplication, makeSource, makeSummary } from '../test/fixtures'
import {
  comingUpSpot,
  daysSince,
  goingQuietFrom,
  nearlyGhosted,
  insightsFrom,
  needsYouFrom,
  toMetrics,
  toStatusCounts,
} from './dashboard'

const NOW = new Date('2026-12-15T12:00:00')

describe('toMetrics', () => {
  it('turns 0–1 rates into percentages and counts', () => {
    const metrics = toMetrics(makeSummary(), {
      goal: 5,
      weeks: [{ week_start: '2026-12-14', applications: 3, goal: 5 }],
    })
    expect(metrics.map((m) => [m.label, m.value, m.hint])).toEqual([
      ['Response rate', '50%', '5 of 10 heard back'],
      ['Applications', 10, '+3 this week'],
      ['Reached an OA', '30%', '3 of 10'],
      ['Reached interview', '10%', '1 of 10'],
      ['Days to first reply', '4.3', 'on average'],
    ])
  })

  it('shows a dash, not 0, when nobody has replied yet', () => {
    const days = toMetrics(makeSummary({ avg_days_to_first_response: null }))[4]!
    expect(days.value).toBe('—')
    expect(days.hint).toBe('No replies yet')
  })
})

it('toStatusCounts keeps pipeline order and drops empty statuses', () => {
  expect(toStatusCounts(makeSummary()).map((row) => row.status)).toEqual([
    'APPLIED',
    'OA',
    'INTERVIEWING',
    'REJECTED',
  ])
})

it('daysSince reads a plain date as a local calendar day', () => {
  expect(daysSince('2026-12-08', NOW)).toBe(7)
  expect(daysSince('2026-12-20', NOW)).toBe(0)
})

describe('needsYouFrom', () => {
  it('lists your next steps, most recent first', () => {
    const items = needsYouFrom(
      [
        makeApplication({
          id: 2,
          next_action: 'PREPARE_OA',
          last_activity_at: '2026-12-14T09:00:00Z',
        }),
        makeApplication({ id: 3, next_action: 'DECIDE', last_activity_at: '2026-12-13T09:00:00Z' }),
        makeApplication({ id: 4, next_action: 'NONE', status: 'REJECTED' }),
      ],
      NOW,
    )
    expect(items.map((item) => [item.applicationId, item.action, item.daysWaiting])).toEqual([
      [2, 'Prepare for OA', 1],
      [3, 'Decide', 2],
    ])
  })

  it('breaks a same-day tie by the kind of step', () => {
    const items = needsYouFrom(
      [
        makeApplication({
          id: 1,
          next_action: 'PREPARE_OA',
          last_activity_at: '2026-12-14T09:00:00Z',
        }),
        makeApplication({ id: 2, next_action: 'DECIDE', last_activity_at: '2026-12-14T09:00:00Z' }),
      ],
      NOW,
    )
    expect(items.map((item) => item.applicationId)).toEqual([2, 1])
  })

  it('prints a plain date as that calendar day', () => {
    const [item] = needsYouFrom(
      [
        makeApplication({
          next_action: 'DECIDE',
          last_activity_at: null,
          applied_at: '2026-12-01',
        }),
      ],
      NOW,
    )
    expect(item!.when).toBe(
      `Since ${new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(2026, 11, 1))}`,
    )
  })

  it('puts due follow-ups on today, after your own steps, with the email one click away', () => {
    const items = needsYouFrom(
      [
        makeApplication({
          id: 1,
          next_action: 'WAITING',
          last_activity_at: '2026-12-01T12:00:00Z',
        }),
        makeApplication({
          id: 2,
          next_action: 'WAITING',
          last_activity_at: '2026-11-20T12:00:00Z',
          followed_up_at: '2026-12-07T12:00:00Z',
        }),
        makeApplication({
          id: 3,
          next_action: 'PREPARE_OA',
          last_activity_at: '2026-10-01T09:00:00Z',
        }),
      ],
      NOW,
    )
    expect(items.map((item) => item.applicationId)).toEqual([3, 1, 2])
    expect(items[0]!.writeEmail).toBe(false)
    expect(items[1]).toMatchObject({
      action: 'Follow up',
      when: 'Today',
      what: 'no reply in 14 days',
      writeEmail: true,
    })
    expect(items[2]!.what).toBe('no reply since you wrote 8 days ago')
  })

  it('keeps the position title exactly as typed (no lowercasing)', () => {
    const items = needsYouFrom(
      [
        makeApplication({
          id: 3,
          position: 'AI Native Software Engineer',
          next_action: 'PREPARE_INTERVIEW',
          status: 'INTERVIEWING',
          last_activity_at: '2026-12-14T09:00:00Z',
        }),
      ],
      NOW,
    )
    expect(items[0]?.what).toBe('AI Native Software Engineer')
  })
})

describe('comingUpSpot', () => {
  it('takes the place of an empty Going quiet card, as tall as Needs you', () => {
    // One step this week and two follow-ups: the dashboard that had a gap on 2026-12-29.
    expect(comingUpSpot([1, 2], 0, 10)).toEqual({ spot: 'instead', rows: 4 })
  })

  it('keeps the Going quiet card when there are too few dates to fill its place', () => {
    expect(comingUpSpot([1, 2], 0, 0).spot).toBe('right')
  })

  it('goes under the shorter card when that evens them out', () => {
    expect(comingUpSpot([6], 1, 10)).toEqual({ spot: 'right', rows: 4 })
    expect(comingUpSpot([], 5, 10)).toEqual({ spot: 'left', rows: 2 })
  })

  it('goes across both when they are about as tall', () => {
    expect(comingUpSpot([2], 2, 10)).toEqual({ spot: 'below', rows: 4 })
    expect(comingUpSpot([], 0, 10)).toEqual({ spot: 'below', rows: 4 })
    expect(comingUpSpot([1], 0, 10)).toEqual({ spot: 'below', rows: 4 })
  })

  it('never asks for more dates than there are', () => {
    expect(comingUpSpot([2], 2, 1).rows).toBe(1)
  })
})

it('goingQuietFrom keeps APPLIED only, longest silence first', () => {
  const items = goingQuietFrom(
    [
      makeApplication({ id: 1, last_activity_at: '2026-12-10T12:00:00Z' }),
      makeApplication({ id: 2, last_activity_at: null, applied_at: '2026-11-25' }),
      makeApplication({ id: 3, status: 'OA', last_activity_at: '2026-11-01T12:00:00Z' }),
    ],
    NOW,
  )
  expect(items.map((item) => [item.applicationId, item.daysQuiet])).toEqual([
    [2, 20],
    [1, 5],
  ])
})

it('nearlyGhosted leaves out what was only just sent', () => {
  const row = (daysQuiet: number) => ({
    applicationId: daysQuiet,
    company: '',
    position: '',
    daysQuiet,
  })
  const shown = (after: number) =>
    nearlyGhosted([20, 11, 10, 0].map(row), after).map((r) => r.daysQuiet)
  expect(shown(21)).toEqual([20, 11])
  expect(shown(40)).toEqual([20])
})

describe('insightsFrom', () => {
  it('compares the best and weakest channel with enough applications', () => {
    const insights = insightsFrom(makeSummary(), [
      makeSource({ source: 'REFERRAL', applications: 12, response_rate: 9 / 12 }),
      makeSource({ source: 'LINKEDIN', applications: 19, response_rate: 3 / 19 }),
      makeSource({ source: 'ATS', applications: 1, response_rate: 1 }), // too few to count
    ])
    expect(insights[0]).toMatchObject({
      headline: 'You hear back more from referrals than from LinkedIn.',
      detail: '9 of 12 replied through referrals, 3 of 19 through LinkedIn.',
    })
  })

  it('says it is too early instead of comparing a handful of applications', () => {
    const insights = insightsFrom(makeSummary({ avg_days_to_first_response: null }), [
      makeSource({ source: 'REFERRAL', applications: 6, response_rate: 4 / 6 }),
      makeSource({ source: 'LINKEDIN', applications: 12, response_rate: 2 / 12 }),
    ])
    expect(insights.map((insight) => insight.headline)).toEqual([
      'Too early to tell which channel works best.',
    ])
  })
})
