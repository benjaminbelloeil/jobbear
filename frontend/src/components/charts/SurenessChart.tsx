interface SurenessChartProps {
  /** Whole percents, one per email. */
  sureness: number[]
  /** At or above this, JobBear acts by itself. */
  threshold: number
}

const FROM = 50
const STEP = 5

/**
 * How sure the AI was about recent emails, split at the chosen threshold. It follows the
 * slider, so you see what a different choice would have meant before saving it.
 */
export default function SurenessChart({ sureness, threshold }: SurenessChartProps) {
  const alone = sureness.filter((percent) => percent >= threshold).length
  const asked = sureness.length - alone
  // 50–54, 55–59 … 95–100. Anything under 50 joins the first group.
  const groups = Array.from({ length: 10 }, (_, index) => {
    const start = FROM + index * STEP
    const inside = sureness.filter((percent) => {
      const slot = Math.min(9, Math.max(0, Math.floor((percent - FROM) / STEP)))
      return slot === index
    })
    return { start, alone: inside.filter((p) => p >= threshold).length, total: inside.length }
  })
  const tallest = Math.max(1, ...groups.map((group) => group.total))

  return (
    <div>
      <p className="text-sm leading-relaxed text-bark-700">
        At <span className="font-semibold text-bark tabular-nums">{threshold}%</span>, JobBear would
        have handled <span className="font-semibold text-bark tabular-nums">{alone}</span> of these{' '}
        <span className="tabular-nums">{sureness.length}</span> emails alone and asked you about{' '}
        <span className="font-semibold text-bark tabular-nums">{asked}</span>.
      </p>
      <div aria-hidden className="mt-4">
        <div className="flex h-28 items-end gap-1 border-b border-birch-300">
          {groups.map((group) => (
            <div
              key={group.start}
              title={`${group.start}–${group.start === 95 ? 100 : group.start + 4}% sure: ${group.total}`}
              className="flex h-full flex-1 flex-col justify-end gap-0.5"
            >
              {group.total - group.alone > 0 && (
                <span
                  className="rounded-t-[4px] bg-honey transition-[height] duration-200"
                  style={{ height: `${((group.total - group.alone) / tallest) * 100}%` }}
                />
              )}
              {group.alone > 0 && (
                <span
                  className={`bg-pine transition-[height] duration-200 ${
                    group.alone === group.total ? 'rounded-t-[4px]' : ''
                  }`}
                  style={{ height: `${(group.alone / tallest) * 100}%` }}
                />
              )}
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-bark-500 tabular-nums">
          <span>50% sure</span>
          <span>75%</span>
          <span>100%</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-bark-500">
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-honey" />
            Asks you
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-pine" />
            Handles alone
          </span>
        </div>
      </div>
    </div>
  )
}
