import type { projectGoal } from '../../lib/goals'
import { plural } from '../../lib/time'

const MAX_DOTS = 120

/**
 * A month at your goal, one dot per application: how many get an interview, how many get
 * some other reply, and how many stay quiet. Big goals put several applications in a dot.
 */
export default function ProjectionDots({
  projection,
}: {
  projection: NonNullable<ReturnType<typeof projectGoal>>
}) {
  const { applications, replies, interviews } = projection
  const perDot = Math.max(1, Math.ceil(applications / MAX_DOTS))
  const total = Math.round(applications / perDot)
  const interviewDots = Math.round(interviews / perDot)
  const replyDots = Math.max(interviewDots, Math.round(replies / perDot))
  const otherReplies = Math.max(0, replies - interviews)
  const parts = [
    { label: 'reach an interview', value: interviews, color: 'bg-honey' },
    { label: 'get another reply', value: otherReplies, color: 'bg-lake' },
    {
      label: 'hear nothing back',
      value: applications - interviews - otherReplies,
      color: 'bg-birch-300',
    },
  ]
  return (
    <div>
      <div aria-hidden className="flex flex-wrap gap-2">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`h-5 w-5 rounded-full transition-colors duration-300 ${
              i < interviewDots ? 'bg-honey' : i < replyDots ? 'bg-lake' : 'bg-birch-300'
            }`}
          />
        ))}
      </div>
      {perDot > 1 && (
        <p className="mt-2 text-xs text-bark-500">Each dot is {perDot} applications.</p>
      )}
      <ul className="mt-5 space-y-2 text-sm">
        {parts.map((part) => (
          <li key={part.label} className="flex items-center gap-2.5">
            <span aria-hidden className={`h-3 w-3 rounded-full ${part.color}`} />
            <span>
              <span className="font-semibold tabular-nums">about {part.value}</span>{' '}
              <span className="text-bark-700">{part.label}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="sr-only">
        Out of {plural(applications, 'application')} in four weeks, estimated from your own rates.
      </p>
    </div>
  )
}
