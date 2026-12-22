import { type FormEvent, useState } from 'react'

import Slider from '../../components/form/Slider'
import Panel from '../../components/Panel'
import ErrorPanel from '../../components/states/ErrorPanel'
import { SettingsTabSkeleton } from '../../components/states/skeletons'
import { usePreferences, useUpdatePreferences } from '../../hooks/usePreferences'
import type { Preferences } from '../../types'

/** Settings → Tracking: when silence counts as ghosted, and when the AI may act alone. */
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
  const [days, setDays] = useState(saved.ghosted_after_days)
  const [sure, setSure] = useState(saved.auto_update_above)
  const changed = days !== saved.ghosted_after_days || sure !== saved.auto_update_above

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!changed || update.isPending) return
    update.mutate({ ghosted_after_days: days, auto_update_above: sure })
  }

  return (
    <form onSubmit={save} className="max-w-4xl">
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Silence" icon="hourglass" description="When JobBear gives up on a reply.">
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
        </Panel>
        <Panel title="Acting alone" icon="sparkle" description="When an email may change a status.">
          <Slider
            label="Only when the AI is at least"
            min={50}
            max={99}
            defaultValue={sure}
            value={sure}
            onChange={(event) => setSure(Number(event.target.value))}
            format={(value) => `${value}% sure`}
            hint="Below that, the email waits in your Inbox for you to decide. Higher means fewer surprises and more to review."
          />
        </Panel>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button type="submit" className="btn-honey" aria-disabled={!changed || update.isPending}>
          {update.isPending ? 'Saving…' : 'Save changes'}
        </button>
        <p className="text-sm text-pine-700" role="status">
          {update.isSuccess && !changed ? 'Saved.' : ''}
        </p>
        {update.isError && (
          <p role="alert" className="text-sm text-berry">
            Your changes weren’t saved. Try again in a moment.
          </p>
        )}
      </div>
    </form>
  )
}
