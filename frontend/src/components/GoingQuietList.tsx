import { Link } from 'react-router-dom'

export interface QuietItem {
  applicationId: number
  company: string
  position: string
  daysQuiet: number
}

interface GoingQuietListProps {
  items: QuietItem[]
  /** Days of silence after which JobBear marks an application ghosted. */
  ghostAfterDays: number
  /** On a dark card. */
  night?: boolean
}

/**
 * Answers "am I being ghosted, or is it just slow?": each meter fills toward the day
 * JobBear will mark the application ghosted, one tick per day. Near the end it turns honey.
 */
export default function GoingQuietList({
  items,
  ghostAfterDays,
  night = false,
}: GoingQuietListProps) {
  const quiet = night ? 'text-birch-300' : 'text-bark-500'
  // More days than this and the ticks are too thin to see: then it is one bar.
  const ticks =
    ghostAfterDays <= 45
      ? `repeating-linear-gradient(90deg, #000 0 calc(100% / ${ghostAfterDays} - 2px), transparent 0 calc(100% / ${ghostAfterDays}))`
      : undefined
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => {
        const share = Math.min(1, item.daysQuiet / ghostAfterDays)
        const left = Math.max(0, ghostAfterDays - item.daysQuiet)
        const late = share >= 0.75
        return (
          <li key={item.applicationId}>
            <Link
              to={`/applications/${item.applicationId}`}
              className={`-mx-2 block rounded-control px-2 py-2 transition-colors duration-150 ${night ? 'hover:bg-birch/5' : 'hover:bg-white'}`}
            >
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">
                  <span className="font-medium">{item.company}</span>
                  <span className={quiet}>, {item.position}</span>
                </span>
                <span className={`flex items-center gap-2 whitespace-nowrap tabular-nums ${quiet}`}>
                  {item.daysQuiet} days quiet
                  <span
                    aria-hidden
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      late
                        ? night
                          ? 'bg-honey text-bark'
                          : 'bg-honey-50 text-honey-800 ring-1 ring-honey/40 ring-inset'
                        : night
                          ? 'bg-birch/10 text-birch-200'
                          : 'bg-birch-200/70 text-bark-700'
                    }`}
                  >
                    {left === 0 ? 'ghosted' : `${left}d left`}
                  </span>
                </span>
              </span>
              <span
                className={`mt-2 block h-2 overflow-hidden rounded-[3px] ${night ? 'bg-birch/15' : 'bg-birch-200'}`}
                style={{ maskImage: ticks }}
                role="meter"
                aria-valuemin={0}
                aria-valuemax={ghostAfterDays}
                aria-valuenow={item.daysQuiet}
                aria-label={`${item.company}: ${left} days until marked ghosted`}
              >
                <span
                  className={`block h-full fill-in ${
                    late
                      ? 'meter-warn bg-linear-to-r from-honey-600 to-honey'
                      : night
                        ? 'bg-birch-300'
                        : 'bg-linear-to-r from-bark to-bark-700'
                  }`}
                  style={
                    {
                      width: `${share * 100}%`,
                      '--delay': `${index * 60}ms`,
                    } as React.CSSProperties
                  }
                />
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
