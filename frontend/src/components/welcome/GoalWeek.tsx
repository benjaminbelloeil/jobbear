import type { CSSProperties } from 'react'

import { paceInWords, spreadOverWeek, WEEKDAYS } from '../../lib/weekPace'

/** Cells in each day's column; anything above is written as "+3". */
const CELLS = 7

/** A weekly goal as a honeycomb: one filled cell per application, a column per weekday. */
export default function GoalWeek({ goal }: { goal: number }) {
  return (
    <figure className="w-full">
      <div aria-hidden className="grid grid-cols-5 gap-2">
        {spreadOverWeek(goal).map((count, day) => (
          <div key={WEEKDAYS[day]} className="grid justify-items-center gap-2">
            <span className="h-4 text-xs font-semibold text-honey-800 tabular-nums">
              {count > CELLS && `+${count - CELLS}`}
            </span>
            <div className="flex flex-col-reverse items-center gap-0.5">
              {Array.from({ length: CELLS }, (_, cell) => (
                <span key={cell} className="comb-cell grid h-5 w-6 bg-birch-200/70">
                  {cell < count && (
                    <span
                      className="comb-cell comb-fill bg-honey"
                      style={{ '--d': `${day * 35 + cell * 30}ms` } as CSSProperties}
                    />
                  )}
                </span>
              ))}
            </div>
            <span className="text-sm text-bark-500">{WEEKDAYS[day]}</span>
          </div>
        ))}
      </div>
      <figcaption className="mt-4 text-center font-medium text-bark">
        {paceInWords(goal)}
      </figcaption>
    </figure>
  )
}
