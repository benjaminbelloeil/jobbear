import { paceInWords, spreadOverWeek } from './weekPace'

describe('weekPace', () => {
  it.each([1, 4, 5, 8, 35, 200])('spreads %i without losing any', (goal) => {
    expect(spreadOverWeek(goal).reduce((sum, day) => sum + day, 0)).toBe(goal)
  })

  it('gives the extra ones to the first days', () => {
    expect(spreadOverWeek(8)).toEqual([2, 2, 2, 1, 1])
  })

  it('says the pace in words', () => {
    expect(paceInWords(1)).toBe('One a day, 1 day a week.')
    expect(paceInWords(3)).toBe('One a day, 3 days a week.')
    expect(paceInWords(8)).toBe('1 or 2 a day, Monday to Friday.')
    expect(paceInWords(35)).toBe('7 a day, Monday to Friday.')
  })
})
