import { useState } from 'react'

import { accessSpans, passDays } from '../../lib/passes'
import type { Billing } from '../../types'

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

/**
 * Your access on one line: the trial, each pass, any gap between them, and today.
 * Drawn on the dark band, so passes are honey and the trial is birch.
 */
export default function AccessTimeline({ billing }: { billing: Billing }) {
  const [now] = useState(() => Date.now())
  const spans = accessSpans(billing)
  const first = spans[0]
  if (!first) return null
  const start = first.start
  const accessEnd = Math.max(now, ...spans.map((span) => span.end))
  // With automatic renewal on, the pass it would add next is drawn after the paid days.
  const renewal = billing.renewal?.state === 'on' ? billing.renewal : null
  const end = accessEnd + (renewal ? passDays(renewal.kind) * 24 * 60 * 60 * 1000 : 0)
  const at = (time: number) => ((time - start) / (end - start)) * 100
  const today = Math.min(100, Math.max(0, at(now)))

  return (
    <div className="mt-7">
      <div aria-hidden className="relative pt-6">
        <span
          className="absolute top-0 text-xs font-semibold whitespace-nowrap text-birch-50"
          // Slides from left- to right-aligned with its own position, so it stays in the band.
          style={{ left: `${today}%`, transform: `translateX(-${today}%)` }}
        >
          Today
        </span>
        <div className="relative h-4 overflow-hidden rounded-full bg-birch/10">
          {spans.map((span) => (
            <span
              key={span.id}
              title={`${span.label}: ${shortDate.format(span.start)} to ${shortDate.format(span.end)}`}
              className={`absolute inset-y-0 border-r-2 border-bark last:border-r-0 ${
                span.kind === 'trial' ? 'bg-birch-300' : 'bg-honey'
              }`}
              style={{ left: `${at(span.start)}%`, width: `${at(span.end) - at(span.start)}%` }}
            />
          ))}
          {renewal && (
            <span
              title={`Next renewal: from ${shortDate.format(accessEnd)}`}
              className="absolute inset-y-0 rounded-r-full border-2 border-dashed border-honey"
              style={{ left: `${at(accessEnd)}%`, right: 0 }}
            />
          )}
          {/* What's already used is dimmed; what's left stays bright. */}
          <span className="absolute inset-y-0 left-0 bg-bark/55" style={{ width: `${today}%` }} />
        </div>
        <span
          className="absolute top-5 h-6 w-0.5 -translate-x-1/2 rounded-full bg-birch-50"
          style={{ left: `${today}%` }}
        />
        <div className="mt-2.5 flex justify-between text-xs text-birch-300 tabular-nums">
          <span>{shortDate.format(start)}</span>
          <span>{end === now ? '' : shortDate.format(end)}</span>
        </div>
      </div>
      <div aria-hidden className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-birch-300">
        {spans.some((span) => span.kind === 'trial') && (
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-birch-300" />
            Free trial
          </span>
        )}
        {spans.some((span) => span.kind === 'pass') && (
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-honey" />
            Pass
          </span>
        )}
        {renewal && (
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-[3px] border border-dashed border-honey" />
            Next renewal
          </span>
        )}
      </div>
      <ul className="sr-only">
        {spans.map((span) => (
          <li key={span.id}>
            {span.label}: {shortDate.format(span.start)} to {shortDate.format(span.end)}
          </li>
        ))}
      </ul>
    </div>
  )
}
