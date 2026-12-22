import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'

import { plural } from '../../lib/time'
import type { EmailActivity, EmailDay } from '../../types'
import { OUTCOME_META, OUTCOMES } from './emailOutcomes'

// Days are UTC dates from the API; format them in UTC so they don't shift.
const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const dayName = (day: string) => shortDate.format(new Date(day))
const totalOf = (day: EmailDay) => OUTCOMES.reduce((sum, key) => sum + day[key], 0)

/** Emails received per day, stacked by what JobBear did with them. */
export default function EmailActivityChart({ activity }: { activity: EmailActivity }) {
  const shown = OUTCOMES.filter((key) => activity[key] > 0)
  return (
    <div>
      <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        {shown.map((key) => (
          <li key={key} className="flex items-center gap-2 text-bark-700">
            <span
              aria-hidden
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: OUTCOME_META[key].hex }}
            />
            {OUTCOME_META[key].label}
            <span className="font-semibold text-bark tabular-nums">{activity[key]}</span>
          </li>
        ))}
      </ul>
      <div
        className="chart-rise -ml-3 h-56"
        role="img"
        aria-label={`Emails received per day over the last ${activity.days.length} days: ${activity.received} in all.`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={activity.days}
            margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="#E4E5DD" />
            <XAxis
              dataKey="day"
              tickFormatter={dayName}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={36}
              tick={{ fill: '#76695F', fontSize: 12 }}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              width={36}
              tick={{ fill: '#76695F', fontSize: 12 }}
            />
            <Tooltip
              cursor={{ fill: '#E4E5DD', opacity: 0.45 }}
              content={DayTooltip}
              animationDuration={150}
            />
            {shown.map((key) => (
              <Bar
                key={key}
                dataKey={key}
                stackId="day"
                fill={OUTCOME_META[key].hex}
                // The panel's own colour between segments, so neighbours stay apart.
                stroke="#FAFAF7"
                strokeWidth={1.5}
                radius={3}
                maxBarSize={20}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* The chart is one image to screen readers; this list carries its values. */}
      <ul className="sr-only">
        {activity.days
          .filter((day) => totalOf(day) > 0)
          .map((day) => (
            <li key={day.day}>
              {dayName(day.day)}:{' '}
              {shown.map((key) => `${OUTCOME_META[key].label} ${day[key]}`).join(', ')}
            </li>
          ))}
      </ul>
    </div>
  )
}

function DayTooltip({ active, payload }: TooltipContentProps) {
  const day = payload?.[0]?.payload as EmailDay | undefined
  if (!active || !day) return null
  return (
    <div className="rounded-xl bg-bark px-3.5 py-2.5 text-xs text-birch-300 shadow-[0_12px_28px_-12px_rgb(42_31_25/0.7)]">
      <p>{dayName(day.day)}</p>
      <p className="mt-0.5 mb-1.5 font-display text-lg leading-tight font-bold text-birch-50 tabular-nums">
        {plural(totalOf(day), 'email')}
      </p>
      {OUTCOMES.filter((key) => day[key] > 0).map((key) => (
        <p key={key} className="flex items-center gap-2 leading-relaxed">
          <span
            className="h-2 w-2 rounded-[2px] ring-1 ring-birch/40"
            style={{ backgroundColor: OUTCOME_META[key].hex }}
          />
          {OUTCOME_META[key].label}
          <span className="ml-auto pl-3 font-semibold text-birch-50 tabular-nums">{day[key]}</span>
        </p>
      ))}
    </div>
  )
}
