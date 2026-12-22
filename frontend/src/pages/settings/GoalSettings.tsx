import { useId, useState } from 'react'
import { Link } from 'react-router-dom'

import ProjectionDots from '../../components/charts/ProjectionDots'
import RateTable from '../../components/charts/RateTable'
import WeeklyVolumeChart from '../../components/charts/WeeklyVolumeChart'
import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { SOURCE_LABELS } from '../../components/statusStyles'
import { usePreferences } from '../../hooks/usePreferences'
import { useSourceStats, useStatsSummary, useWeeklyStats } from '../../hooks/useStats'
import { goalProgress, MIN_FOR_PROJECTION, projectGoal } from '../../lib/goals'
import { plural } from '../../lib/time'
import type { Preferences } from '../../types'
import { useSettingsDraft } from './draft'

const MAX_GOAL = 200
/** Up to this goal, the week is drawn as one block per application. */
const MAX_BLOCKS = 40

/** Settings → Goals: the weekly goal, how it has gone, and what it is likely to lead to. */
export default function GoalSettings() {
  const preferences = usePreferences()
  if (preferences.isPending) return <SettingsTabSkeleton tab="goals" />
  if (preferences.isError)
    return (
      <ErrorPanel
        error={preferences.error}
        what="your goal"
        onRetry={() => void preferences.refetch()}
        compact
      />
    )
  return <Goals saved={preferences.data} />
}

/** Everything here is drawn against the goal in the stepper, before it's saved. */
function Goals({ saved }: { saved: Preferences }) {
  const goal = useSettingsDraft(saved).values.weekly_goal
  const weekly = useWeeklyStats()
  const summary = useStatsSummary()
  const sources = useSourceStats()

  const progress = weekly.data ? goalProgress(weekly.data.weeks, goal) : null
  const projection = summary.data ? projectGoal(summary.data, goal) : null
  const used = (sources.data ?? [])
    .filter((row) => row.applications > 0)
    .sort((a, b) => b.applications - a.applications)

  return (
    <div className="space-y-6">
      <ThisWeek saved={saved} goal={goal} progress={progress} />

      <section className="grid panel lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 p-5 sm:p-6">
          <h2 className="text-lg font-bold tracking-tight">Your last weeks</h2>
          <p className="mt-0.5 mb-5 text-sm text-bark-500">
            Change the goal above to see which weeks would have met it.
          </p>
          {weekly.isError ? (
            <ErrorPanel
              error={weekly.error}
              what="your weeks"
              onRetry={() => void weekly.refetch()}
              compact
            />
          ) : weekly.data ? (
            <WeeklyVolumeChart weeks={weekly.data.weeks} goal={goal} height={260} />
          ) : (
            <div className="h-72" aria-busy="true" aria-label="Loading your weeks" />
          )}
        </div>
        <div className="min-w-0 border-birch-200 p-5 max-lg:border-t sm:p-6 lg:border-l">
          <h2 className="text-lg font-bold tracking-tight">A month at {goal} a week</h2>
          {projection ? (
            <>
              <p className="mt-0.5 mb-5 text-sm text-bark-500">
                {projection.applications} applications, at the rates you’ve had so far.
              </p>
              <ProjectionDots projection={projection} />
              <p className="mt-5 text-sm text-bark-500">An estimate, not a promise.</p>
            </>
          ) : (
            <p className="mt-2 max-w-[50ch] text-sm leading-relaxed text-bark-500">
              After {MIN_FOR_PROJECTION} applications, this shows how many replies and interviews a
              month at your goal usually brings.
            </p>
          )}
        </div>
      </section>

      {used.length > 0 && (
        <Panel
          title="Where your applications work best"
          description="How each place you apply has worked for you."
          actions={
            <Link to="/applications/new" className="btn-soft">
              <Icon name="plus" size={15} />
              New application
            </Link>
          }
        >
          <RateTable
            ariaLabel="Response and interview rate by source"
            labelHeader="Source"
            rows={used.map((row) => ({
              ...row,
              id: row.source,
              label: SOURCE_LABELS[row.source],
              hint: row.applications < 3 ? 'Too few to compare yet' : undefined,
            }))}
          />
        </Panel>
      )}
    </div>
  )
}

type Progress = ReturnType<typeof goalProgress>

/** The dark band: this week against the goal, and the goal itself. */
function ThisWeek({
  saved,
  goal,
  progress,
}: {
  saved: Preferences
  goal: number
  progress: Progress | null
}) {
  // Days left in the week, today included. Weeks run Monday to Sunday, as in the chart.
  const [days] = useState(() => 7 - ((new Date().getDay() + 6) % 7))
  const sent = progress?.thisWeek ?? 0
  const left = Math.max(0, goal - sent)
  const pace = Math.ceil(left / days)

  return (
    <section aria-labelledby="week-title" className="rounded-panel bg-bark text-birch-50">
      <div className="grid gap-x-12 gap-y-8 p-6 sm:p-7 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex min-w-0 flex-col">
          <h2 id="week-title" className="text-2xl font-bold tracking-tight sm:text-3xl">
            {progress ? `${sent} of ${goal} sent this week` : 'This week'}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-birch-300">
            {!progress
              ? 'Counting your applications.'
              : left === 0
                ? 'Goal met. Anything more is a bonus.'
                : days === 1
                  ? `${left} to go today.`
                  : `${left} to go by Sunday. ${pace === 1 ? 'One a day' : `About ${pace} a day`} gets you there.`}
          </p>
          <div
            role="meter"
            aria-label="Applications this week"
            aria-valuemin={0}
            aria-valuemax={goal}
            aria-valuenow={Math.min(goal, sent)}
            className="mt-6 flex h-11 gap-1 lg:mt-auto"
          >
            {goal <= MAX_BLOCKS ? (
              Array.from({ length: goal }, (_, i) => (
                <span
                  key={i}
                  className={`min-w-0 flex-1 rounded-[5px] transition-colors duration-300 ${
                    i < sent ? 'bg-honey' : 'bg-birch/10'
                  }`}
                />
              ))
            ) : (
              <span className="flex-1 overflow-hidden rounded-[5px] bg-birch/10">
                <span
                  className="block h-full fill-in bg-honey"
                  style={{ width: `${Math.min(100, (sent / goal) * 100)}%` }}
                />
              </span>
            )}
          </div>
        </div>
        <GoalStepper saved={saved} goal={goal} progress={progress} />
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-birch/15 px-6 py-5 sm:grid-cols-4 sm:px-7">
        {[
          {
            label: 'Weeks you met it',
            value: progress?.finished ? `${progress.met} of ${progress.finished}` : 'None yet',
          },
          {
            label: 'Current streak',
            value: progress?.streak ? plural(progress.streak, 'week') : 'None yet',
          },
          { label: 'A usual week', value: progress?.finished ? progress.average : 'Not known yet' },
          { label: 'Best week', value: progress?.finished ? progress.best : 'Not known yet' },
        ].map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs text-birch-300">{stat.label}</dt>
            <dd className="mt-1 font-semibold tabular-nums">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** The goal as a number you can type or step, with shortcuts from your own weeks. */
function GoalStepper({
  saved,
  goal,
  progress,
}: {
  saved: Preferences
  goal: number
  progress: Progress | null
}) {
  const { change, setInvalid } = useSettingsDraft(saved)
  // Set only while the field holds something that isn't a goal ("" while retyping it).
  const [invalidText, setInvalidText] = useState<string | null>(null)
  const inputId = useId()
  const errorId = useId()

  const set = (value: number) => {
    setInvalidText(null)
    setInvalid(false)
    change({ weekly_goal: Math.min(MAX_GOAL, Math.max(1, value)) })
  }
  const type = (text: string) => {
    const value = Number(text)
    if (text !== '' && Number.isInteger(value) && value >= 1 && value <= MAX_GOAL) set(value)
    else {
      setInvalidText(text)
      setInvalid(true)
    }
  }

  const shortcuts = progress?.finished
    ? [
        { label: 'Usual week', value: progress.average },
        { label: 'Best week', value: progress.best },
      ].filter((s, i, all) => s.value > 0 && all.findIndex((o) => o.value === s.value) === i)
    : [10, 20, 35].map((value) => ({ label: '', value }))
  const step =
    'grid h-12 w-12 place-items-center rounded-full border border-birch/25 text-birch-50 transition duration-150 hover:border-birch/50 hover:bg-birch/10 active:scale-95 disabled:opacity-40'

  return (
    <div className="border-birch/15 max-lg:border-t max-lg:pt-6 lg:border-l lg:pl-12">
      <label htmlFor={inputId} className="block text-sm font-semibold">
        Applications a week
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          className={step}
          aria-label="One fewer a week"
          disabled={goal <= 1}
          onClick={() => set(goal - 1)}
        >
          <Icon name="minus" size={18} />
        </button>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_GOAL}
          value={invalidText ?? goal}
          onChange={(event) => type(event.target.value)}
          // Left empty or out of range: go back to the last goal that made sense.
          onBlur={() => {
            if (invalidText !== null) set(goal)
          }}
          aria-invalid={invalidText !== null}
          aria-describedby={invalidText !== null ? errorId : undefined}
          className="h-16 w-28 [appearance:textfield] rounded-control border border-transparent bg-birch/10 text-center font-display text-4xl font-bold text-honey tabular-nums caret-honey hover:border-birch/25 [&::-webkit-inner-spin-button]:appearance-none"
        />
        <button
          type="button"
          className={step}
          aria-label="One more a week"
          disabled={goal >= MAX_GOAL}
          onClick={() => set(goal + 1)}
        >
          <Icon name="plus" size={18} />
        </button>
      </div>
      {invalidText !== null && (
        <p id={errorId} className="mt-2 text-sm font-medium text-honey">
          Pick a whole number from 1 to {MAX_GOAL}.
        </p>
      )}
      <div role="group" aria-label="Suggested goals" className="mt-4 flex flex-wrap gap-2">
        {shortcuts.map(({ label, value }) => (
          <button
            key={value}
            type="button"
            aria-pressed={goal === value}
            onClick={() => set(value)}
            className="rounded-full border border-birch/25 px-3 py-1.5 text-xs font-medium text-birch-50 tabular-nums transition-colors duration-150 hover:border-birch/50 hover:bg-birch/10 aria-pressed:border-honey aria-pressed:text-honey"
          >
            {label ? `${label}: ${value}` : value}
          </button>
        ))}
      </div>
    </div>
  )
}
