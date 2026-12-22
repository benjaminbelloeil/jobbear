import { Link } from 'react-router-dom'

import RateTable from '../../components/charts/RateTable'
import WeeklyVolumeChart from '../../components/charts/WeeklyVolumeChart'
import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { SOURCE_LABELS } from '../../components/statusStyles'
import { GoalForm } from '../../components/welcome/StepActions'
import { usePreferences } from '../../hooks/usePreferences'
import { useSourceStats, useStatsSummary, useWeeklyStats } from '../../hooks/useStats'
import { goalProgress, MIN_FOR_PROJECTION, projectGoal } from '../../lib/goals'
import { plural } from '../../lib/time'

/** Settings → Goals: the weekly goal, how it has gone, and what it is likely to lead to. */
export default function GoalSettings() {
  const preferences = usePreferences()
  const weekly = useWeeklyStats()
  const summary = useStatsSummary()
  const sources = useSourceStats()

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

  const goal = preferences.data.weekly_goal
  const progress = weekly.data ? goalProgress(weekly.data.weeks, goal) : null
  const projection = summary.data ? projectGoal(summary.data, goal) : null
  const used = (sources.data ?? [])
    .filter((row) => row.applications > 0)
    .sort((a, b) => b.applications - a.applications)

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel
          title="Weekly goal"
          icon="target"
          description="Drawn on the dashboard chart and counted in the sidebar."
        >
          <GoalForm current={goal} />
          {progress && (
            <div className="mt-6 border-t border-birch-200 pt-5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-semibold">This week</span>
                <span className="text-bark-500 tabular-nums">
                  <span className="font-semibold text-bark">{progress.thisWeek}</span> of {goal}
                </span>
              </div>
              <div
                role="meter"
                aria-label="Applications this week"
                aria-valuemin={0}
                aria-valuemax={goal}
                aria-valuenow={Math.min(goal, progress.thisWeek)}
                className="mt-2 h-2.5 overflow-hidden rounded-full bg-birch-200"
              >
                <span
                  className="block h-full fill-in rounded-full bg-honey"
                  style={{ width: `${Math.min(100, (progress.thisWeek / goal) * 100)}%` }}
                />
              </div>
              <p className="mt-2 text-sm text-bark-500">
                {progress.thisWeek >= goal
                  ? 'Goal met. Anything more is a bonus.'
                  : `${goal - progress.thisWeek} to go by Sunday.`}
              </p>
            </div>
          )}
        </Panel>

        <Panel title="How it’s going" icon="chart" description="Applications sent each week.">
          {weekly.isError ? (
            <ErrorPanel
              error={weekly.error}
              what="your weeks"
              onRetry={() => void weekly.refetch()}
              compact
            />
          ) : weekly.data ? (
            <WeeklyVolumeChart weeks={weekly.data.weeks} goal={goal} height={230} />
          ) : (
            <div className="h-64" aria-busy="true" aria-label="Loading your weeks" />
          )}
        </Panel>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel
          title="Your rhythm"
          icon="calendar"
          description="Finished weeks only, against the goal you have now."
        >
          {progress && progress.finished > 0 ? (
            <dl className="divide-y divide-birch-200 text-sm">
              {[
                {
                  label: 'Weeks you met it',
                  value: `${progress.met} of ${progress.finished}`,
                },
                {
                  label: 'Current streak',
                  value: progress.streak ? plural(progress.streak, 'week') : 'None yet',
                },
                { label: 'A usual week', value: plural(progress.average, 'application') },
                { label: 'Best week', value: plural(progress.best, 'application') },
              ].map((row) => (
                <div key={row.label} className="flex justify-between gap-4 py-3 first:pt-0">
                  <dt className="text-bark-700">{row.label}</dt>
                  <dd className="font-semibold tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-bark-500">Your first full week shows up here.</p>
          )}
          {progress && progress.finished >= 4 && progress.average < goal / 2 && (
            <p className="mt-2 text-sm leading-relaxed text-bark-700">
              Your usual week is under half the goal. A lower one you hit often tends to be easier
              to keep.
            </p>
          )}
        </Panel>

        <Panel
          title="What it adds up to"
          icon="interview"
          description={`Four weeks at ${goal} a week, at the rates you’ve had so far.`}
        >
          {projection ? (
            <>
              <ol className="space-y-4">
                {[
                  { label: 'Applications', value: projection.applications, color: 'bg-bark-700' },
                  { label: 'Replies', value: projection.replies, color: 'bg-lake' },
                  { label: 'Interviews', value: projection.interviews, color: 'bg-honey' },
                ].map((row) => (
                  <li key={row.label}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-bark-700">{row.label}</span>
                      <span className="font-semibold tabular-nums">
                        {row.label === 'Applications' ? '' : 'about '}
                        {row.value}
                      </span>
                    </div>
                    <div aria-hidden className="mt-1.5 h-2.5 rounded-full bg-birch-200">
                      <span
                        className={`block h-full fill-in rounded-full ${row.color}`}
                        style={{ width: `${(row.value / projection.applications) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-sm text-bark-500">
                An estimate from your own numbers, not a promise.
              </p>
            </>
          ) : (
            <p className="text-sm leading-relaxed text-bark-500">
              After {MIN_FOR_PROJECTION} applications, this shows how many replies and interviews a
              month at your goal usually brings.
            </p>
          )}
        </Panel>
      </div>

      {used.length > 0 && (
        <Panel
          title="Where to spend it"
          icon="funnel"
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
