import { isDemo } from '../mode'
import { sampleKeywordMatch, type SampleKeywordMatch } from '../sample/data'

/**
 * The keyword match, which has no endpoint yet. The demo shows it from sample data so the
 * screen can be judged; a real build shows the panel's empty state.
 */
export function useKeywordMatch(id: number): SampleKeywordMatch | undefined {
  return isDemo() ? sampleKeywordMatch[id] : undefined
}
