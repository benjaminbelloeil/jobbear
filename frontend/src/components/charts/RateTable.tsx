import Icon, { type IconName } from '../Icon'

export interface RateRow {
  id: string | number
  label: string
  /** Optional second line under the label, e.g. "Too few to compare yet". */
  hint?: string
  icon?: IconName
  /** Clearly ahead of the others. Say so in the hint too: colour alone isn't enough. */
  best?: boolean
  applications: number
  /** 0–1 */
  response_rate: number
  /** 0–1 */
  interview_rate: number
}

interface RateTableProps {
  rows: RateRow[]
  /** Heading of the first column, e.g. "Source" or "Resume". */
  labelHeader: string
  ariaLabel: string
}

const percent = (rate: number) => `${Math.round(rate * 100)}%`

/**
 * Compares groups side by side: how many applications went out in each one, and how often
 * they turned into a response and an interview. Used for channels and for resume versions.
 *
 * In a narrow space, such as a phone, each percentage sits above its bar so nothing hides
 * off to the side. It follows the width of the table's own box, not of the screen.
 */
export default function RateTable({ rows, labelHeader, ariaLabel }: RateTableProps) {
  return (
    <div className="@container overflow-x-auto">
      <table aria-label={ariaLabel} className="w-full text-sm">
        <thead>
          <tr className="text-left text-bark-500">
            <th scope="col" className="pb-3 pl-2 font-medium">
              {labelHeader}
            </th>
            <th scope="col" className="pb-3 text-right font-medium">
              Sent
            </th>
            <th scope="col" className="w-[26%] pb-3 pl-4 font-medium @lg:w-[38%] @lg:pl-6">
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="hidden h-2 w-2 shrink-0 rounded-full bg-bark @lg:block"
                />
                <span className="hidden @lg:inline">Got a response</span>
                <span className="@lg:hidden">Reply</span>
              </span>
            </th>
            <th scope="col" className="w-[26%] pr-2 pb-3 pl-4 font-medium @lg:pl-6">
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="hidden h-2 w-2 shrink-0 rounded-full bg-honey @lg:block"
                />
                <span className="hidden @lg:inline">Reached interview</span>
                <span className="@lg:hidden">Interview</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-birch-200/80">
          {rows.map((row, index) => (
            <tr
              key={row.id}
              className={`transition-colors duration-150 ${row.best ? 'bg-honey-50' : 'hover:bg-white'}`}
            >
              <th scope="row" className="rounded-l-control py-3.5 pl-2 text-left font-medium">
                <span className="flex items-center gap-3">
                  {row.icon && (
                    <span className="icon-tile hidden @lg:grid">
                      <Icon name={row.icon} size={17} />
                    </span>
                  )}
                  <span>
                    {row.label}
                    {row.hint && (
                      <span
                        className={`mt-0.5 block text-xs ${row.best ? 'font-semibold text-honey-800' : 'font-normal text-bark-500'}`}
                      >
                        {row.hint}
                      </span>
                    )}
                  </span>
                </span>
              </th>
              <td className="py-3.5 text-right text-bark-500 tabular-nums">{row.applications}</td>
              <td className="py-3.5 pl-4 @lg:pl-6">
                <RateBar
                  rate={row.response_rate}
                  tone="bg-linear-to-r from-bark to-bark-700"
                  delay={index * 70}
                />
              </td>
              <td className="rounded-r-control py-3.5 pr-2 pl-4 @lg:pl-6">
                <RateBar
                  rate={row.interview_rate}
                  tone="bg-linear-to-r from-honey-600 to-honey"
                  delay={120 + index * 70}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function RateBar({ rate, tone, delay = 0 }: { rate: number; tone: string; delay?: number }) {
  return (
    <span className="flex flex-col-reverse gap-1.5 @lg:flex-row @lg:items-center @lg:gap-3">
      <span className="h-2.5 overflow-hidden rounded-full bg-birch-200 @lg:flex-1">
        <span
          className={`block h-full fill-in rounded-full ${tone}`}
          style={{ width: percent(rate), '--delay': `${delay}ms` } as React.CSSProperties}
        />
      </span>
      <span className="font-medium tabular-nums @lg:w-10 @lg:text-right">{percent(rate)}</span>
    </span>
  )
}
