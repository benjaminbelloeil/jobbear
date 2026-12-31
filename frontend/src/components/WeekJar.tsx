import { goalProgress } from '../lib/goals'
import type { WeeklyStats } from '../types'
import HoneyJar from './HoneyJar'

/** This week against the goal, and how the weeks before it went. */
export default function WeekJar({ weeks, goal }: WeeklyStats) {
  const { thisWeek: done, finished, met, best } = goalProgress(weeks, goal)
  const left = Math.max(0, goal - done)
  return (
    <>
      <h2 className="text-lg font-bold tracking-tight">This week’s jar</h2>
      <p className="mt-0.5 text-sm text-birch-300">
        {left > 0
          ? `${left} more ${left === 1 ? 'application fills' : 'applications fill'} it.`
          : 'Full. You met your goal.'}
      </p>
      <div className="my-auto flex items-center justify-center gap-6 py-5">
        <HoneyJar share={goal > 0 ? done / goal : 1} className="h-36 shrink-0" />
        <p className="font-display leading-none font-bold tabular-nums">
          <span className="text-6xl tracking-tight text-honey">{done}</span>
          <span className="mt-2 block font-sans text-sm font-medium text-birch-300">of {goal}</span>
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-4 border-t border-birch/10 pt-4 text-sm">
        <div>
          <dt className="text-birch-300">Goal met</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">
            {finished > 0
              ? `${met} of ${finished} ${finished === 1 ? 'week' : 'weeks'}`
              : 'No full week yet'}
          </dd>
        </div>
        <div>
          <dt className="text-birch-300">Best week</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{Math.max(best, done)} sent</dd>
        </div>
      </dl>
    </>
  )
}
