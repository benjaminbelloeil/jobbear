/*
 * When is "A gets more replies than B" true, and when is it luck? One rule for every
 * comparison JobBear makes (channels, resume versions, the search report), so no page claims
 * more than another. Two checks, both needed before a winner is named:
 *
 *   1. Each group has at least MIN_TO_COMPARE applications. Below that it is too early.
 *   2. Their likely ranges (95% Wilson intervals) don't overlap.
 *
 * Why Wilson and not the textbook "rate ± error": with few applications, or rates near 0% or
 * 100%, the textbook range is far too narrow (0 of 10 gives exactly 0% to 0%). "No overlap" is
 * a strict test on purpose: comparing the best group with the worst of several makes lucky
 * gaps more common, and staying quiet costs less than sending someone the wrong way.
 */

/** Fewer applications than this in a group and its rate says more about luck than about it. */
export const MIN_TO_COMPARE = 10

/** Standard deviations that cover 95% of a normal distribution. */
const Z = 1.96

export interface Rated {
  applications: number
  /** 0–1 */
  response_rate: number
}

export type Comparison<T extends Rated> =
  { verdict: 'too_early' } | { verdict: 'unclear' | 'clear'; best: T; worst: T }

/** How many applications a rate stands for (the API sends rates, not counts). */
export const countOf = (rate: number, total: number) => Math.round(rate * total)

/** Where the real reply rate probably lies, given what happened so far. Both ends are 0–1. */
export function likelyRange(replies: number, applications: number): { low: number; high: number } {
  if (applications === 0) return { low: 0, high: 1 }
  const n = applications
  const p = replies / n
  const scale = 1 + Z ** 2 / n
  const centre = (p + Z ** 2 / (2 * n)) / scale
  const margin = (Z / scale) * Math.sqrt((p * (1 - p)) / n + Z ** 2 / (4 * n ** 2))
  return { low: centre - margin, high: centre + margin }
}

const rangeOf = (row: Rated) =>
  likelyRange(countOf(row.response_rate, row.applications), row.applications)

/**
 * Compare the best group with the others, among groups big enough to judge. `worst` is the
 * weakest group it clearly beats. Not simply the weakest of all: that one can be small, and its
 * wide range would hide a clear win over a bigger group.
 */
export function compareRates<T extends Rated>(rows: T[]): Comparison<T> {
  const ready = rows
    .filter((row) => row.applications >= MIN_TO_COMPARE)
    .sort((a, b) => b.response_rate - a.response_rate)
  const best = ready[0]
  const weakest = ready.at(-1)
  if (!best || !weakest || best === weakest) return { verdict: 'too_early' }
  const floor = rangeOf(best).low
  const beaten = ready.filter((row) => floor > rangeOf(row).high).at(-1)
  return beaten
    ? { verdict: 'clear', best, worst: beaten }
    : { verdict: 'unclear', best, worst: weakest }
}

/**
 * The one group that clearly beats every other group big enough to judge, if there is one.
 * Stricter than `compareRates`, which only needs to beat one of them: "best" is a claim about all.
 */
export function clearWinner<T extends Rated>(rows: T[]): T | undefined {
  const ready = rows.filter((row) => row.applications >= MIN_TO_COMPARE)
  if (ready.length < 2) return undefined
  return ready.find((row) =>
    ready.every((other) => other === row || rangeOf(row).low > rangeOf(other).high),
  )
}
