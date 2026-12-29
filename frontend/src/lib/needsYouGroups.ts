import type { NeedsYouItem } from '../components/NeedsYouList'

/** Older than this, a step is filed under "Earlier" instead of "This week". */
const THIS_WEEK_DAYS = 7

export const isToday = (item: NeedsYouItem) => item.when.toLowerCase() === 'today'

/** The list's groups, in the order they are shown. */
export function groupsOf(items: NeedsYouItem[]) {
  const steps = items.filter((item) => !item.writeEmail)
  const rest = steps.filter((item) => !isToday(item))
  return {
    today: steps.filter(isToday),
    // Honest headings: a step waiting since August is not "later this week".
    thisWeek: rest.filter((item) => (item.daysWaiting ?? 0) <= THIS_WEEK_DAYS),
    earlier: rest.filter((item) => (item.daysWaiting ?? 0) > THIS_WEEK_DAYS),
    followUps: items.filter((item) => item.writeEmail),
  }
}

/** How many rows each group has, for working out how tall the list is. */
export const groupSizes = (items: NeedsYouItem[]) =>
  Object.values(groupsOf(items))
    .map((group) => group.length)
    .filter((rows) => rows > 0)
