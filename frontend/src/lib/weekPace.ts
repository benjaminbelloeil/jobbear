export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** The goal spread over the working week, the extra ones going to the first days. */
export function spreadOverWeek(goal: number): number[] {
  const each = Math.floor(goal / WEEKDAYS.length)
  const extra = goal % WEEKDAYS.length
  return WEEKDAYS.map((_, day) => each + (day < extra ? 1 : 0))
}

/** "3 or 4 a day, Monday to Friday." */
export function paceInWords(goal: number): string {
  const each = Math.floor(goal / WEEKDAYS.length)
  if (each === 0) return `One a day, ${goal} ${goal === 1 ? 'day' : 'days'} a week.`
  const pace = goal % WEEKDAYS.length === 0 ? `${each}` : `${each} or ${each + 1}`
  return `${pace} a day, Monday to Friday.`
}
