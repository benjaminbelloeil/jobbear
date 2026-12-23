import { compareRates, likelyRange } from './evidence'

const row = (id: string, replies: number, applications: number) => ({
  id,
  applications,
  response_rate: applications === 0 ? 0 : replies / applications,
})

describe('likelyRange', () => {
  // Reference values for the 95% Wilson score interval.
  it('is wide for a few applications and narrow for many', () => {
    const few = likelyRange(5, 10)
    expect(few.low).toBeCloseTo(0.237, 3)
    expect(few.high).toBeCloseTo(0.763, 3)
    const many = likelyRange(500, 1000)
    expect(many.low).toBeCloseTo(0.469, 3)
    expect(many.high).toBeCloseTo(0.531, 3)
  })

  it('knows nothing about zero applications', () => {
    expect(likelyRange(0, 0)).toEqual({ low: 0, high: 1 })
  })
})

describe('compareRates', () => {
  it('is too early with 15 applications split over two groups, however big the gap', () => {
    expect(compareRates([row('A', 0, 8), row('B', 7, 7)]).verdict).toBe('too_early')
  })

  it('needs two groups with at least 10 each: 9 is not enough, 10 is', () => {
    expect(compareRates([row('A', 9, 9), row('B', 0, 30)]).verdict).toBe('too_early')
    expect(compareRates([row('A', 10, 10), row('B', 0, 30)]).verdict).toBe('clear')
  })

  it('names no winner when the gap could be luck', () => {
    // 38% against 21% sounds like a lot; with 21 and 14 sends it is not.
    expect(compareRates([row('v2', 3, 14), row('v3', 8, 21)])).toMatchObject({
      verdict: 'unclear',
      best: { id: 'v3' },
      worst: { id: 'v2' },
    })
  })

  it('names a winner when the gap is too big for luck', () => {
    expect(compareRates([row('LinkedIn', 3, 19), row('Referral', 9, 12)])).toMatchObject({
      verdict: 'clear',
      best: { id: 'Referral' },
      worst: { id: 'LinkedIn' },
    })
  })

  it('does not let a small group hide a clear win over a bigger one', () => {
    expect(
      compareRates([row('Referral', 9, 20), row('LinkedIn', 2, 100), row('ATS', 0, 10)]),
    ).toMatchObject({ verdict: 'clear', best: { id: 'Referral' }, worst: { id: 'LinkedIn' } })
  })

  it('names no winner when nobody replied', () => {
    expect(compareRates([row('A', 0, 40), row('B', 0, 40)]).verdict).toBe('unclear')
  })
})
