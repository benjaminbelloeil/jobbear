import { clearWinner, MIN_TO_COMPARE } from '../../lib/evidence'
import type { ApplicationSource } from '../../types'
import { SOURCE_LABELS } from '../statusStyles'
import type { IconName } from '../Icon'
import RateTable from './RateTable'

// TODO(me): keep this shape in sync with whatever the per-source stats endpoint returns.
export interface SourceFunnelRow {
  source: ApplicationSource
  applications: number
  /** 0–1 */
  response_rate: number
  /** 0–1 */
  interview_rate: number
}

const ICONS: Record<ApplicationSource, IconName> = {
  REFERRAL: 'userPlus',
  LINKEDIN: 'user',
  COMPANY_SITE: 'building',
  ATS: 'briefcase',
  OTHER: 'globe',
}

/**
 * Compares channels side by side: how many applications went out through each source,
 * and how often they turned into a response and an interview. The ones with enough applications
 * to compare come first, best on top; a winner is only named when it is more than luck.
 */
export default function SourceFunnel({ rows }: { rows: SourceFunnelRow[] }) {
  // "Other" is a mix of everything else, not a channel someone can choose to use more.
  const best = clearWinner(rows.filter((row) => row.source !== 'OTHER'))?.source
  const enough = (row: SourceFunnelRow) => row.applications >= MIN_TO_COMPARE
  const ordered = [...rows].sort(
    (a, b) =>
      Number(enough(b)) - Number(enough(a)) ||
      (enough(a) ? b.response_rate - a.response_rate : b.applications - a.applications),
  )
  return (
    <RateTable
      labelHeader="Source"
      ariaLabel="Response and interview rate by source"
      rows={ordered.map((row) => ({
        ...row,
        id: row.source,
        label: SOURCE_LABELS[row.source],
        icon: ICONS[row.source],
        best: row.source === best,
        hint:
          row.source === best
            ? 'Best reply rate'
            : row.source !== 'OTHER' && row.applications > 0 && row.applications < MIN_TO_COMPARE
              ? 'Too few to compare yet'
              : undefined,
      }))}
    />
  )
}
