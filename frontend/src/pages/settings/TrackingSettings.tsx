import { type FormEvent, useState } from 'react'

import SurenessChart from '../../components/charts/SurenessChart'
import Slider from '../../components/form/Slider'
import GoingQuietList from '../../components/GoingQuietList'
import Icon from '../../components/Icon'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { useGoingQuiet } from '../../hooks/useDashboard'
import { useEmailActivity } from '../../hooks/useEmailActivity'
import { usePreferences, useUpdatePreferences } from '../../hooks/usePreferences'
import { useStatsSummary } from '../../hooks/useStats'
import { plural } from '../../lib/time'
import type { Preferences } from '../../types'

/** Settings → Tracking: when to nudge, when to give up, and when the AI may act alone. */
export default function TrackingSettings() {
  const preferences = usePreferences()
  if (preferences.isPending) return <SettingsTabSkeleton tab="tracking" />
  if (preferences.isError)
    return (
      <ErrorPanel
        error={preferences.error}
        what="your tracking settings"
        onRetry={() => void preferences.refetch()}
        compact
      />
    )
  return <TrackingForm saved={preferences.data} />
}

function TrackingForm({ saved }: { saved: Preferences }) {
  const update = useUpdatePreferences()
  const [followUp, setFollowUp] = useState(saved.follow_up_after_days)
  const [days, setDays] = useState(saved.ghosted_after_days)
  const [sure, setSure] = useState(saved.auto_update_above)
  const changed =
    followUp !== saved.follow_up_after_days ||
    days !== saved.ghosted_after_days ||
    sure !== saved.auto_update_above

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!changed || update.isPending) return
    update.mutate({
      follow_up_after_days: followUp,
      ghosted_after_days: days,
      auto_update_above: sure,
    })
  }

  return (
    <form onSubmit={save} className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Silence and follow-ups"
          icon="hourglass"
          description="When JobBear suggests a nudge, and when it gives up."
        >
          <div className="space-y-7">
            <Slider
              label="Suggest a follow-up after"
              min={3}
              max={60}
              defaultValue={followUp}
              value={followUp}
              onChange={(event) => setFollowUp(Number(event.target.value))}
              format={(value) => `${value} days`}
              hint="It shows up under “Needs you” on the dashboard."
            />
            <Slider
              label="Mark as ghosted after"
              min={7}
              max={90}
              defaultValue={days}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              format={(value) => `${value} days`}
              hint="Checked once a day. A late reply still updates the application, and you can always undo it."
            />
          </div>
          {followUp >= days && (
            <p role="status" className="mt-5 flex items-start gap-2 text-sm text-honey-800">
              <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
              Applications would be ghosted before the follow-up is suggested.
            </p>
          )}
        </Panel>
        <WaitingNow followUp={followUp} ghostAfter={days} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ActingAlone sure={sure} onChange={setSure} />
        <Replies />
      </div>

      <div className="sticky bottom-28 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-panel border border-birch-300 bg-birch-50 px-5 py-3.5 shadow-[0_18px_40px_-24px_rgb(42_31_25/0.5)] lg:bottom-4">
        <p className="min-w-0 flex-1 text-sm text-bark-700" role="status">
          {changed
            ? 'You have unsaved changes.'
            : update.isSuccess
              ? 'Saved.'
              : 'Move a slider to see what it would change.'}
        </p>
        {update.isError && (
          <p role="alert" className="text-sm text-berry">
            Your changes weren’t saved. Try again in a moment.
          </p>
        )}
        <button type="submit" className="btn-honey" aria-disabled={!changed || update.isPending}>
          {update.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}

/** The real applications waiting on a reply, measured against the sliders as you move them. */
function WaitingNow({ followUp, ghostAfter }: { followUp: number; ghostAfter: number }) {
  const quiet = useGoingQuiet()
  const ghosted = quiet.daysQuiet.filter((days) => days >= ghostAfter).length
  const due = quiet.daysQuiet.filter((days) => days >= followUp && days < ghostAfter).length

  return (
    <Panel
      title="Waiting on a reply"
      icon="clock"
      description="Your quietest applications, against the days you pick."
    >
      {quiet.error ? (
        <ErrorPanel
          error={quiet.error}
          what="your applications"
          onRetry={() => void quiet.refetch()}
          compact
        />
      ) : quiet.isPending ? (
        <div className="h-48" aria-busy="true" aria-label="Loading your applications" />
      ) : quiet.items.length === 0 ? (
        <p className="text-sm text-bark-500">Nothing is waiting on a reply right now.</p>
      ) : (
        <>
          <p className="mb-4 text-sm leading-relaxed text-bark-700">
            With these settings, <span className="font-semibold text-bark">{due}</span> of{' '}
            {plural(quiet.daysQuiet.length, 'waiting application')} {due === 1 ? 'is' : 'are'} due a
            follow-up and <span className="font-semibold text-bark">{ghosted}</span> would be marked
            ghosted.
          </p>
          <GoingQuietList items={quiet.items.slice(0, 4)} ghostAfterDays={ghostAfter} />
        </>
      )}
    </Panel>
  )
}

function ActingAlone({ sure, onChange }: { sure: number; onChange: (sure: number) => void }) {
  const activity = useEmailActivity()
  return (
    <Panel title="Acting alone" icon="sparkle" description="When an email may change a status.">
      <Slider
        label="Only when the AI is at least"
        min={50}
        max={99}
        defaultValue={sure}
        value={sure}
        onChange={(event) => onChange(Number(event.target.value))}
        format={(value) => `${value}% sure`}
        hint="Below that, the email waits in your Inbox for you to decide."
      />
      <div className="mt-6 border-t border-birch-200 pt-5">
        <h3 className="mb-1 font-sans text-sm font-semibold">Your last 30 days</h3>
        {activity.isError ? (
          <p className="text-sm text-bark-500">Couldn’t load your recent email.</p>
        ) : !activity.data ? (
          <div className="h-44" aria-busy="true" aria-label="Loading your recent email" />
        ) : activity.data.sureness.length === 0 ? (
          <p className="text-sm leading-relaxed text-bark-500">
            Once email about your applications arrives, this shows how sure the AI was each time, so
            you can pick a number that fits.
          </p>
        ) : (
          <SurenessChart sureness={activity.data.sureness} threshold={sure} />
        )}
      </div>
    </Panel>
  )
}

// Keep in step with services/stats.py NOT_A_REPLY and services/ghosting.py.
const REPLIES = ['A rejection', 'An online assessment', 'An interview invite', 'An offer']
const NOT_REPLIES = [
  '“We got your application” receipts',
  'Being marked ghosted',
  'Withdrawing yourself',
]

function Replies() {
  const summary = useStatsSummary()
  const data = summary.data
  return (
    <Panel
      title="What counts as a reply"
      icon="mail"
      description="Used for your response rate everywhere in JobBear."
    >
      {data && data.total > 0 && (
        <p className="mb-5 text-sm leading-relaxed text-bark-700">
          <span className="font-semibold text-bark">{Math.round(data.response_rate * 100)}%</span>{' '}
          of your {plural(data.total, 'application')} got a reply
          {data.avg_days_to_first_response !== null && (
            <>
              , after{' '}
              <span className="font-semibold text-bark">
                {data.avg_days_to_first_response.toFixed(1)} days
              </span>{' '}
              on average
            </>
          )}
          .
        </p>
      )}
      <div className="grid gap-6 sm:grid-cols-2">
        <ReplyList title="Counts" items={REPLIES} counts />
        <ReplyList title="Doesn’t count" items={NOT_REPLIES} />
      </div>
    </Panel>
  )
}

function ReplyList({ title, items, counts }: { title: string; items: string[]; counts?: boolean }) {
  return (
    <div>
      <h3 className="font-sans text-sm font-semibold">{title}</h3>
      <ul className="mt-2.5 space-y-2.5">
        {items.map((item) => (
          <li key={item} className="flex gap-2.5 text-sm text-bark-700">
            <Icon
              name={counts ? 'check' : 'x'}
              size={16}
              className={`mt-0.5 shrink-0 ${counts ? 'text-pine' : 'text-bark-400'}`}
            />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}
