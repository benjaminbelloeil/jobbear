import type { StatsSummary } from '../types'
import { goalProgress, projectGoal } from './goals'

const weeks = (...counts: number[]) =>
  counts.map((applications, index) => ({
    week_start: `2026-10-${String(5 + index)}`,
    applications,
    goal: 5,
  }))

describe('goalProgress', () => {
  it('ignores the weeks before the search and the week still running', () => {
    expect(goalProgress(weeks(0, 0, 6, 2, 7, 5, 1), 5)).toEqual({
      thisWeek: 1,
      finished: 4,
      met: 3,
      streak: 2,
      average: 5,
      best: 7,
    })
  })

  it('counts this week in the streak once it is met', () => {
    expect(goalProgress(weeks(5, 5), 5).streak).toBe(2)
  })

  it('has nothing to say before the first application', () => {
    expect(goalProgress(weeks(0, 0), 5)).toMatchObject({ finished: 0, streak: 0, best: 0 })
  })
})

describe('projectGoal', () => {
  const summary = (total: number) =>
    ({ total, response_rate: 0.3, interview_rate: 0.1 }) as StatsSummary

  it('needs enough applications to go on', () => {
    expect(projectGoal(summary(9), 5)).toBeNull()
    expect(projectGoal(summary(10), 5)).toEqual({ applications: 20, replies: 6, interviews: 2 })
  })
})
