import type { EmailActivity } from '../../types'
import { OUTCOME_META, OUTCOMES } from './emailOutcomes'

/** The same emails as parts of a whole: one segmented bar, then what each part means. */
export default function OutcomeBreakdown({ activity }: { activity: EmailActivity }) {
  const shown = OUTCOMES.filter((key) => activity[key] > 0)
  return (
    <div>
      <div aria-hidden className="flex h-3.5 fill-in gap-0.5 overflow-hidden rounded-full">
        {shown.map((key) => (
          <span
            key={key}
            className="h-full"
            style={{ flexGrow: activity[key], backgroundColor: OUTCOME_META[key].hex }}
          />
        ))}
      </div>
      <dl className="mt-4 divide-y divide-birch-200">
        {shown.map((key) => (
          <div key={key} className="flex items-baseline justify-between gap-4 py-2.5 last:pb-0">
            <dt className="flex items-baseline gap-2.5 text-sm">
              <span
                aria-hidden
                className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: OUTCOME_META[key].hex }}
              />
              <span>
                <span className="font-semibold">{OUTCOME_META[key].label}</span>
                <span className="block text-bark-500">{OUTCOME_META[key].detail}</span>
              </span>
            </dt>
            <dd className="text-sm whitespace-nowrap tabular-nums">
              <span className="font-semibold">{activity[key]}</span>{' '}
              <span className="text-bark-500">
                {Math.round((activity[key] / activity.received) * 100)}%
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
