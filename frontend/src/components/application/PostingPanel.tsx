import { type FormEvent, useId, useState } from 'react'

import { useUpdateApplication } from '../../hooks/useMutations'
import { usePostingLookup } from '../../hooks/usePostingLookup'
import { errorMessage } from '../../lib/apiErrors'
import { LIMITS, postingProblem } from '../../lib/applicationForm'
import { canReadPosting } from '../../lib/postingLink'
import type { Application } from '../../types'
import EmptyState from '../EmptyState'
import AutoTextarea from '../form/AutoTextarea'
import Icon from '../Icon'
import Panel from '../Panel'

const savedOn = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

/** The job description kept with an application: read it, paste it in later, or change it. */
export default function PostingPanel({ app }: { app: Application }) {
  const update = useUpdateApplication(app.id)
  const lookup = usePostingLookup()
  const link = app.job_url && canReadPosting(app.job_url) ? app.job_url : null
  const id = useId()
  const saved = app.posting_text ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const editing = draft !== null
  const problem = editing ? postingProblem(draft) : undefined

  const close = () => {
    setDraft(null)
    update.reset()
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (draft === null || problem || update.isPending) return
    update.mutate({ posting_text: draft.trim() || null }, { onSuccess: () => setDraft(null) })
  }
  const error =
    problem ??
    (update.error ? errorMessage(update.error, 'The posting wasn’t saved. Try again.') : '')

  return (
    <Panel
      title="The posting"
      description={
        app.posting_saved_at
          ? `Saved ${savedOn.format(new Date(app.posting_saved_at))}, so you keep it after the listing comes down.`
          : 'Not saved for this application.'
      }
      actions={
        saved &&
        !editing && (
          <button type="button" onClick={() => setDraft(saved)} className="btn-ghost">
            <Icon name="pencil" size={15} />
            Edit posting
          </button>
        )
      }
    >
      {editing ? (
        <form onSubmit={save}>
          <label htmlFor={id} className="label">
            Job description
          </label>
          <AutoTextarea
            id={id}
            autoFocus
            minRows={6}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-invalid={problem ? true : undefined}
            aria-describedby={`${id}-error`}
            placeholder="Paste the full posting: what you'd do and what they're looking for."
            className="mt-1.5 field max-h-128 overflow-y-auto leading-relaxed"
          />
          <p
            id={`${id}-error`}
            role="alert"
            className="mt-2 text-sm font-medium text-berry empty:hidden"
          >
            {error}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="submit"
              aria-disabled={update.isPending || !!problem || undefined}
              aria-busy={update.isPending || undefined}
              className="btn-primary aria-disabled:opacity-70"
            >
              {update.isPending ? 'Saving…' : 'Save posting'}
            </button>
            <button type="button" onClick={close} className="btn-ghost">
              Cancel
            </button>
            {draft.length > LIMITS.posting_text * 0.9 && (
              <span className="ml-auto text-sm text-bark-500 tabular-nums">
                {draft.length.toLocaleString()} of {LIMITS.posting_text.toLocaleString()}
              </span>
            )}
          </div>
        </form>
      ) : saved ? (
        <div
          tabIndex={0}
          role="region"
          aria-label="Saved job posting"
          className="max-h-80 overflow-y-auto rounded-control border border-birch-200 bg-birch px-4 py-3.5 text-sm leading-relaxed wrap-break-word whitespace-pre-line text-bark-700"
        >
          {saved}
        </div>
      ) : (
        <EmptyState
          compact
          title="No posting saved"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {link && (
                <button
                  type="button"
                  onClick={() => {
                    if (lookup.isPending) return
                    lookup.mutate(link, {
                      onSuccess: (posting) => setDraft(posting.posting_text ?? ''),
                    })
                  }}
                  aria-busy={lookup.isPending || undefined}
                  className="btn-primary"
                >
                  <Icon name="download" size={16} />
                  {lookup.isPending ? 'Reading the link…' : 'Get it from the link'}
                </button>
              )}
              <button type="button" onClick={() => setDraft('')} className="btn-soft">
                <Icon name="plus" size={16} />
                Paste the posting
              </button>
            </div>
          }
        >
          {lookup.error && (
            <p role="alert" className="mb-2 font-medium text-berry">
              {errorMessage(lookup.error, 'The posting didn’t load. Paste it instead.')}
            </p>
          )}
          Listings often come down before they reply. Keep a copy here for the interview.
        </EmptyState>
      )}
    </Panel>
  )
}
