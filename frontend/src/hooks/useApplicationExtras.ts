import { isDemo } from '../mode'
import {
  sampleEmailLinks,
  sampleKeywordMatch,
  type SampleEmailLink,
  type SampleKeywordMatch,
} from '../sample/data'

export interface ApplicationExtras {
  match?: SampleKeywordMatch
  links: SampleEmailLink[]
}

/**
 * The parts of an application that have no endpoint yet: the keyword match and the links found
 * in its emails. The demo shows them from sample data so the screen can be judged; a real
 * build shows each panel's empty state.
 */
export function useApplicationExtras(id: number): ApplicationExtras {
  if (!isDemo()) return { links: [] }
  return { match: sampleKeywordMatch[id], links: sampleEmailLinks[id] ?? [] }
}
