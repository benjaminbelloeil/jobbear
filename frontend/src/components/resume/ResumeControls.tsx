import { type ChangeEvent, type FormEvent, type ReactNode, useRef, useState } from 'react'

import { useDeleteResume, useDownloadResume, useUpdateResume } from '../../hooks/useResumes'
import { errorMessage } from '../../lib/apiErrors'
import type { Resume } from '../../types'
import Icon from '../Icon'
import { pdfProblem } from './pdfFile'

/** The name of a version, edited where it stands. */
export function ResumeName({ resume, children }: { resume: Resume; children?: ReactNode }) {
  const update = useUpdateResume(resume.id)
  const [draft, setDraft] = useState<string | null>(null)
  const [empty, setEmpty] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)

  const close = () => {
    setDraft(null)
    setEmpty(false)
    update.reset()
    // The button comes back on the next frame; keyboard users continue from it.
    requestAnimationFrame(() => editButton.current?.focus())
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    const name = draft?.trim() ?? ''
    if (update.isPending) return
    if (!name) return setEmpty(true)
    if (name === resume.name) return close()
    update.mutate({ name }, { onSuccess: close })
  }
  const error = empty
    ? 'Give this version a name.'
    : update.error
      ? errorMessage(update.error, 'The name wasn’t saved. Try again.')
      : ''

  if (draft === null) {
    return (
      <div>
        <div className="flex items-start gap-1">
          <h2
            id="version-title"
            className="min-w-0 font-display text-2xl font-bold tracking-tight wrap-break-word sm:text-3xl"
          >
            {resume.name}
          </h2>
          <button
            ref={editButton}
            type="button"
            onClick={() => setDraft(resume.name)}
            aria-label={`Rename ${resume.name}`}
            className="btn-ghost shrink-0 px-2.5"
          >
            <Icon name="pencil" size={16} />
          </button>
        </div>
        {children}
      </div>
    )
  }
  return (
    <form noValidate onSubmit={save}>
      <h2 id="version-title" className="sr-only">
        {resume.name}
      </h2>
      <label htmlFor="version-name" className="label">
        Version name
      </label>
      <div className="mt-1.5 flex flex-wrap gap-2">
        <input
          id="version-name"
          autoFocus
          maxLength={80}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value)
            setEmpty(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close()
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby="version-name-error"
          className="field min-w-40 flex-1"
        />
        <button type="submit" aria-busy={update.isPending || undefined} className="btn-primary">
          {update.isPending ? 'Saving…' : 'Save name'}
        </button>
        <button type="button" onClick={close} className="btn-ghost">
          Cancel
        </button>
      </div>
      <p
        id="version-name-error"
        role="alert"
        className="mt-2 text-sm font-medium text-berry empty:hidden"
      >
        {error}
      </p>
    </form>
  )
}

/** On: every new application records this version by itself, including those from email. */
export function DefaultSwitch({ resume }: { resume: Resume }) {
  const update = useUpdateResume(resume.id)
  const on = update.isPending ? update.variables.is_default : resume.is_default
  return (
    <div>
      <label className="flex cursor-pointer items-start justify-between gap-4 rounded-control border border-birch-300 bg-birch px-4 py-3 transition-colors hover:border-bark-400 has-checked:border-honey-600 has-checked:bg-honey-50/60">
        <span>
          <span className="block text-sm font-semibold">Use for new applications</span>
          <span className="mt-0.5 block text-sm leading-relaxed text-bark-700">
            JobBear records it on every application you add, also the ones from your email. You can
            pick another one each time.
          </span>
        </span>
        <input
          type="checkbox"
          checked={on}
          onChange={(event) => {
            if (!update.isPending) update.mutate({ is_default: event.target.checked })
          }}
          className="switch mt-0.5"
        />
      </label>
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {update.error ? errorMessage(update.error, 'That wasn’t saved. Try again.') : ''}
      </p>
    </div>
  )
}

/** Replace the PDF, download it, or delete the version. */
export function ResumeActions({ resume, onDeleted }: { resume: Resume; onDeleted: () => void }) {
  const replace = useUpdateResume(resume.id)
  const remove = useDeleteResume(resume.id)
  const download = useDownloadResume()
  const [confirming, setConfirming] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const sent = resume.applications

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || replace.isPending) return
    const found = pdfProblem(file)
    setProblem(found)
    replace.reset()
    if (!found) replace.mutate({ file })
  }
  const failed = replace.error ?? remove.error ?? download.error
  const message = problem ?? (failed ? errorMessage(failed, 'That didn’t work. Try again.') : '')

  return (
    <div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="w-full text-sm text-bark-700">
            Delete {resume.name} and its PDF? This can’t be undone.
            {sent > 0 &&
              ` The ${sent === 1 ? 'application' : `${sent} applications`} you sent with it will show no resume.`}
          </p>
          <button
            type="button"
            autoFocus
            onClick={() => {
              if (!remove.isPending) remove.mutate(undefined, { onSuccess: onDeleted })
            }}
            aria-busy={remove.isPending || undefined}
            className="btn-soft text-berry hover:bg-berry-50 hover:text-berry"
          >
            {remove.isPending ? 'Deleting…' : 'Delete version'}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="btn-ghost">
            Keep it
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label
            className={`btn-soft cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bark has-focus-visible:outline-solid ${
              replace.isPending ? 'cursor-wait opacity-70' : ''
            }`}
          >
            <Icon name="swap" size={15} />
            {replace.isPending ? 'Replacing…' : 'Replace PDF'}
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={pick}
              aria-busy={replace.isPending || undefined}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              if (!download.isPending) download.mutate(resume)
            }}
            aria-busy={download.isPending || undefined}
            className="btn-soft"
          >
            <Icon name="download" size={15} />
            {download.isPending ? 'Downloading…' : 'Download'}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="btn-ghost text-berry hover:bg-berry-50 hover:text-berry"
          >
            Delete
          </button>
        </div>
      )}
      <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
        {message}
      </p>
    </div>
  )
}
