import { type FormEvent, useState } from 'react'

import { useChangeStatus } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import { ALLOWED_TRANSITIONS } from '../../lib/statusRules'
import type { Application, ApplicationStatus } from '../../types'
import Select from '../form/Select'
import Icon from '../Icon'
import Panel from '../Panel'
import { STATUS_META } from '../statusStyles'

/**
 * Move an application to its next status. Only the moves the backend's rules allow are
 * offered; if the server still refuses one (422), its own message is shown, since it says
 * exactly which move was refused.
 */
export default function StatusChangePanel({
  app,
  onChanged,
}: {
  app: Application
  onChanged?: () => void
}) {
  const changeStatus = useChangeStatus(app.id)
  const [toStatus, setToStatus] = useState<ApplicationStatus | ''>('')
  const [note, setNote] = useState('')
  const [moved, setMoved] = useState<ApplicationStatus | null>(null)
  const [missing, setMissing] = useState(false)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (changeStatus.isPending) return
    if (!toStatus) {
      setMissing(true)
      document.getElementById('to_status')?.focus()
      return
    }
    changeStatus.mutate(
      { to_status: toStatus, note: note.trim() || null },
      {
        onSuccess: (updated) => {
          setMoved(updated.status)
          onChanged?.()
          setToStatus('')
          setNote('')
        },
      },
    )
  }

  const error = changeStatus.error
    ? errorMessage(changeStatus.error, 'The status didn’t change. Try again.')
    : null

  return (
    <Panel title="Change status" description="Each change is added to the history.">
      <form onSubmit={handleSubmit} noValidate className="space-y-3">
        <Select
          id="to_status"
          label="New status"
          placeholder="Choose a status"
          value={toStatus}
          onChange={(value) => {
            setToStatus(value as ApplicationStatus)
            setMissing(false)
            setMoved(null)
            changeStatus.reset()
          }}
          options={ALLOWED_TRANSITIONS[app.status].map((status) => ({
            value: status,
            label: STATUS_META[status].label,
            dot: STATUS_META[status].hex,
          }))}
          error={missing ? 'Choose where it moves to.' : undefined}
        />
        <label className="block">
          <span className="label">Note (optional)</span>
          <span className="field-group mt-1.5">
            <Icon name="note" size={17} className="field-icon" />
            <input
              className="field"
              placeholder="e.g. Phone screen went well"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </span>
        </label>
        <button
          type="submit"
          aria-disabled={changeStatus.isPending || undefined}
          aria-busy={changeStatus.isPending || undefined}
          className="btn-primary w-full aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          {changeStatus.isPending ? 'Saving…' : 'Save status'}
        </button>
        {/* Two fixed live regions (switching one element's role is announced unreliably). */}
        <p role="status" className="text-sm text-bark-700 empty:hidden">
          {!error && moved ? `Moved to ${STATUS_META[moved].label}.` : ''}
        </p>
        <p role="alert" className="text-sm font-medium text-berry empty:hidden">
          {error ?? ''}
        </p>
      </form>
    </Panel>
  )
}
