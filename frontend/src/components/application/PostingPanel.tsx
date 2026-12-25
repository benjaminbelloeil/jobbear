import { type FormEvent, useId, useState } from 'react'

import { useFindPosting, useUpdateApplication } from '../../hooks/useMutations'
import { usePostingLookup } from '../../hooks/usePostingLookup'
import { errorMessage } from '../../lib/apiErrors'
import { LIMITS, postingProblem } from '../../lib/applicationForm'
import { isAboutJob, linkedInDescription } from '../../lib/copiedPosting'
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
  const find = useFindPosting(app.id)
  const link = app.job_url && canReadPosting(app.job_url) ? app.job_url : null
  const id = useId()
  const saved = app.posting_text ?? ''
  const [draft, setDraft] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const editing = draft !== null
  const problem = editing ? postingProblem(draft) : undefined

  const close = () => {
    setDraft(null)
    setNote('')
    update.reset()
  }

  /** Text copied from the job's page: saved if it's surely this job, else shown to check. */
  const take = (page: string) => {
    const found = linkedInDescription(page)
    const mine = isAboutJob(page, app.position, app.company?.name ?? '')
    setNote(found && !mine ? 'This page may be about another job. Check it before you save.' : '')
    if (found && mine && !postingProblem(found)) {
      // If saving fails, the text is still there to try again.
      update.mutate({ posting_text: found }, { onSuccess: close, onError: () => setDraft(found) })
    } else {
      setDraft((found ?? page).trim())
    }
  }
  const pasteCopied = async () => {
    if (update.isPending) return
    let page = ''
    try {
      page = await navigator.clipboard.readText()
    } catch {
      // The browser said no, or can't: the box opens empty and the user pastes into it.
    }
    take(page)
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
            onPaste={(event) => {
              const page = event.clipboardData.getData('text/plain')
              if (!linkedInDescription(page)) return
              event.preventDefault()
              take(page)
            }}
            aria-invalid={problem ? true : undefined}
            aria-describedby={`${id}-error`}
            placeholder="Paste the description, or the whole job page if it's on LinkedIn."
            className="mt-1.5 field max-h-128 overflow-y-auto leading-relaxed"
          />
          <p
            id={`${id}-error`}
            role="alert"
            className="mt-2 text-sm font-medium text-berry empty:hidden"
          >
            {error}
          </p>
          {note && (
            <p role="status" className="mt-2 text-sm font-medium text-bark-700">
              {note}
            </p>
          )}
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
        <>
          <div
            tabIndex={0}
            role="region"
            aria-label="Saved job posting"
            className="max-h-80 overflow-y-auto rounded-control border border-birch-200 bg-birch px-4 py-3.5 text-sm leading-relaxed wrap-break-word whitespace-pre-line text-bark-700"
          >
            {saved}
          </div>
          {app.posting_source_url && (
            <p className="mt-3 text-sm text-bark-500">
              Found on the company’s own job board.{' '}
              <a
                href={app.posting_source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-bark"
              >
                Check it’s your job
              </a>
            </p>
          )}
        </>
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
              <button
                type="button"
                onClick={() => void pasteCopied()}
                aria-busy={update.isPending || undefined}
                className={link ? 'btn-soft' : 'btn-primary'}
              >
                <Icon name="paste" size={16} />
                {update.isPending ? 'Saving…' : 'Paste the job page'}
              </button>
              {!link && (
                <button
                  type="button"
                  onClick={() => {
                    if (!find.isPending) find.mutate()
                  }}
                  aria-busy={find.isPending || undefined}
                  className="btn-soft"
                >
                  <Icon name="search" size={16} />
                  {find.isPending ? 'Looking…' : 'Look on the company’s site'}
                </button>
              )}
            </div>
          }
        >
          {lookup.error && (
            <p role="alert" className="mb-2 font-medium text-berry">
              {errorMessage(lookup.error, 'The posting didn’t load. Paste it instead.')}
            </p>
          )}
          {find.error && (
            <p role="alert" className="mb-2 font-medium text-berry">
              {errorMessage(find.error, 'The search didn’t work. Paste the job page instead.')}
            </p>
          )}
          {link
            ? 'Listings often come down before they reply. Keep a copy here for the interview.'
            : 'Open the job’s page, select all of it and copy. Then paste it here: on LinkedIn, JobBear keeps only the description.'}
        </EmptyState>
      )}
    </Panel>
  )
}
