import { isDemo } from '../mode'
import {
  sampleEmailLinks,
  sampleKeywordMatch,
  samplePostings,
  sampleResumeByApplication,
  sampleResumes,
  type SampleEmailLink,
  type SampleKeywordMatch,
  type SampleResume,
} from '../sample/data'

export interface ApplicationExtras {
  posting?: { saved_at: string; text: string }
  resume?: SampleResume
  match?: SampleKeywordMatch
  links: SampleEmailLink[]
  /** Every resume version, for the "Resume sent" picker. */
  resumes: SampleResume[]
}

/**
 * The parts of an application that have no backend yet: the saved posting (v1.5), the resume
 * that was sent and its keyword match (v2), and links found in emails. The demo shows them from
 * sample data so the screen can be judged; a real build shows each panel's empty state until
 * the endpoints exist. When they do, this becomes a set of useQuery calls like the others.
 */
export function useApplicationExtras(id: number): ApplicationExtras {
  if (!isDemo()) return { links: [], resumes: [] }
  return {
    posting: samplePostings[id],
    resume: sampleResumes.find((r) => r.id === sampleResumeByApplication[id]),
    match: sampleKeywordMatch[id],
    links: sampleEmailLinks[id] ?? [],
    resumes: sampleResumes,
  }
}

/** Resume versions for a "Resume sent" picker: sample ones in the demo, none until v2. */
export function useResumeVersions(): SampleResume[] {
  return isDemo() ? sampleResumes : []
}
