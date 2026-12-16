import { useState } from 'react'

import { useUpdateApplication } from '../../hooks/useMutations'
import { errorMessage } from '../../lib/apiErrors'
import type { Application } from '../../types'
import AutoTextarea from '../form/AutoTextarea'
import Panel from '../Panel'

/** Private notes, saved with PATCH when you press Save (the button shows once you edit). */
export default function NotesPanel({ app }: { app: Application }) {
  const update = useUpdateApplication(app.id)
  const saved = app.notes ?? ''
  const [draft, setDraft] = useState(saved)
  const changed = draft !== saved

  const save = () => {
    if (!changed || update.isPending) return
    const sent = draft
    update.mutate(
      { notes: draft.trim() || null },
      // Show what was stored (trimmed), so the box doesn't look unsaved afterwards. Only if
      // nothing was typed while saving: that newer text must not be overwritten.
      {
        onSuccess: (updated) =>
          setDraft((current) => (current === sent ? (updated.notes ?? '') : current)),
      },
    )
  }

  return (
    <Panel title="Notes" description="Only you see these." className="flex-1">
      <label className="block">
        <span className="sr-only">Notes</span>
        <AutoTextarea
          minRows={4}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            update.reset()
          }}
          placeholder="Who you spoke to, what to prepare, what they asked."
          className="field leading-relaxed"
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {changed && (
          <>
            <button
              type="button"
              onClick={save}
              aria-disabled={update.isPending || undefined}
              className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
            >
              {update.isPending ? 'Saving…' : 'Save notes'}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(saved)
                update.reset()
              }}
              className="btn-ghost"
            >
              Discard
            </button>
          </>
        )}
        {/* Two fixed live regions (switching one element's role is announced unreliably). */}
        <p role="status" className="text-sm text-bark-500 empty:hidden">
          {update.isSuccess && !changed ? 'Saved.' : ''}
        </p>
        <p role="alert" className="text-sm font-medium text-berry empty:hidden">
          {update.isError ? errorMessage(update.error, 'Your notes weren’t saved. Try again.') : ''}
        </p>
      </div>
    </Panel>
  )
}
