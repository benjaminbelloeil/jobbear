import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { GoalForm } from '../../components/welcome/StepActions'
import { usePreferences } from '../../hooks/usePreferences'
import { useWeeklyStats } from '../../hooks/useStats'

const weekOf = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

/** Settings → Goals: the weekly applications goal, and how the last weeks went against it. */
export default function GoalSettings() {
  const preferences = usePreferences()
  const weekly = useWeeklyStats()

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
  const weeks = weekly.data?.weeks.slice(-4) ?? []

  return (
    <div className="grid max-w-4xl items-start gap-6 lg:grid-cols-2">
      <Panel
        title="Weekly goal"
        icon="target"
        description="Drawn on the dashboard chart and counted in the sidebar."
      >
        <GoalForm current={goal} />
      </Panel>

      <Panel title="The last four weeks" icon="calendar" description="Against your current goal.">
        {weeks.length === 0 ? (
          <p className="text-sm text-bark-500">
            {weekly.isPending ? 'Counting…' : 'Nothing to count yet.'}
          </p>
        ) : (
          <ul className="divide-y divide-birch-200">
            {weeks.map((week, index) => {
              const met = week.applications >= goal
              const current = index === weeks.length - 1
              return (
                <li
                  key={week.week_start}
                  className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                >
                  <span className="text-sm font-semibold">
                    {current ? 'This week' : `Week of ${weekOf.format(new Date(week.week_start))}`}
                  </span>
                  <span className="flex items-center gap-2 text-sm text-bark-500 tabular-nums">
                    <span>
                      <span className="font-semibold text-bark">{week.applications}</span> of {goal}
                    </span>
                    {met && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-pine-50 px-2 py-0.5 text-xs font-semibold text-pine-700">
                        <Icon name="check" size={12} />
                        Met
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
    </div>
  )
}
