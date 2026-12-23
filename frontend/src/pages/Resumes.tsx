import { type FormEvent, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import RateTable from '../components/charts/RateTable'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import { pdfProblem } from '../components/resume/pdfFile'
import ResumeUploadButton from '../components/resume/ResumeUploadButton'
import { ResumesEmpty } from '../components/states/empties'
import ErrorPanel from '../components/states/ErrorPanel'
import PageState from '../components/states/PageState'
import { ResumesSkeleton } from '../components/states/skeletons'
import StatusBadge from '../components/StatusBadge'
import { useApplications } from '../hooks/useApplications'
import {
  type ResumeChanges,
  useDeleteResume,
  useDownloadResume,
  useResumes,
  useUpdateResume,
} from '../hooks/useResumes'
import { errorMessage } from '../lib/apiErrors'
import { compareRates, MIN_TO_COMPARE } from '../lib/evidence'
import type { Resume } from '../types'

const plainDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const percent = (rate: number) => `${Math.round(rate * 100)}%`

/** A tiny drawn page: a name line, then text lines of different lengths. */
function PageThumb({ dark }: { dark: boolean }) {
  const ink = dark ? 'bg-birch/25' : 'bg-bark/15'
  return (
    <span
      aria-hidden
      className={`block h-20 w-16 shrink-0 rounded-md p-2 shadow-[0_8px_16px_-10px_rgba(42,31,25,0.6)] ${
        dark ? 'bg-bark-700' : 'bg-white ring-1 ring-birch-300'
      }`}
    >
      <span className={`block h-1.5 w-8 rounded-full ${dark ? 'bg-honey' : 'bg-bark/40'}`} />
      {[10, 12, 8, 11, 6, 12, 9].map((w, i) => (
        <span
          key={i}
          className={`mt-1 block h-1 rounded-full ${ink}`}
          style={{ width: `${w * 4}px` }}
        />
      ))}
    </span>
  )
}

function VersionCard({
  resume,
  best,
  selected,
  onSelect,
}: {
  resume: Resume
  best: boolean
  selected: boolean
  onSelect: () => void
}) {
  const tooFew = resume.applications < MIN_TO_COMPARE
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`group relative flex h-full w-full flex-col rounded-panel p-5 text-left transition duration-200 ease-arrive hover:-translate-y-0.5 motion-reduce:transform-none ${
        best
          ? 'bg-bark text-birch-50 shadow-[0_24px_48px_-30px_rgba(42,31,25,0.9)]'
          : 'border border-birch-200 bg-birch-50 hover:border-birch-300'
      } ${selected ? 'ring-2 ring-honey ring-offset-2 ring-offset-birch' : ''}`}
    >
      <span className="flex items-start justify-between gap-3">
        <PageThumb dark={best} />
        {best && (
          <span className="rounded-full bg-honey px-2.5 py-1 text-xs font-bold text-bark">
            Most replies
          </span>
        )}
      </span>
      <span className="mt-4 block font-display text-lg font-bold tracking-tight">
        {resume.name}
      </span>
      <span className={`block truncate text-sm ${best ? 'text-birch-300' : 'text-bark-500'}`}>
        {resume.file_name}
      </span>
      <span className="mt-4 flex items-baseline gap-2">
        <span
          className={`font-display text-3xl font-extrabold tracking-tight tabular-nums ${best ? 'text-honey' : ''}`}
        >
          {resume.applications === 0 ? 'Not sent yet' : percent(resume.response_rate)}
        </span>
        {resume.applications > 0 && (
          <span className={`text-sm ${best ? 'text-birch-300' : 'text-bark-500'}`}>
            replies, {resume.applications} sent
          </span>
        )}
      </span>
      {tooFew && resume.applications > 0 && (
        <span className={`mt-1 text-xs ${best ? 'text-birch-300' : 'text-bark-500'}`}>
          Too few sends to compare yet
        </span>
      )}
    </button>
  )
}

/**
 * The road from sending to an interview for one version: three bars on one scale, so the
 * drop-off reads at a glance. A tick on the replies bar marks your average across versions.
 */
function Funnel({ resume, average }: { resume: Resume; average: number }) {
  const { applications: sent, replies, interviews } = resume
  const steps = [
    { label: 'Sent', count: sent, share: 1, bar: 'bg-bark', note: 'applications sent with it' },
    {
      label: 'Replies',
      count: replies,
      share: resume.response_rate,
      bar: 'bg-honey',
      note: `${percent(resume.response_rate)} got a reply`,
    },
    {
      label: 'Interviews',
      count: interviews,
      share: resume.interview_rate,
      bar: 'bg-pine',
      note: `${percent(resume.interview_rate)} reached an interview`,
    },
  ]
  const diff = Math.round((resume.response_rate - average) * 100)

  return (
    <div>
      <ol className="space-y-4">
        {steps.map((step) => (
          <li
            key={step.label}
            className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-4"
          >
            <span>
              <span className="block font-display text-2xl leading-none font-bold tabular-nums">
                {step.count}
              </span>
              <span className="mt-1 block text-xs font-medium text-bark-500">{step.label}</span>
            </span>
            <span className="block">
              <span className="relative block h-3 rounded-full bg-birch-200">
                <span
                  className={`absolute inset-y-0 left-0 fill-in rounded-full ${step.bar}`}
                  style={{ width: `${Math.max(step.share * 100, step.count > 0 ? 2 : 0)}%` }}
                />
                {step.label === 'Replies' && (
                  <span
                    aria-hidden
                    className="absolute -inset-y-1 w-0.5 rounded-full bg-bark"
                    style={{ left: `${average * 100}%` }}
                  />
                )}
              </span>
              <span className="mt-1.5 block text-sm text-bark-500">{step.note}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-bark-700">
        <span aria-hidden className="inline-block h-3.5 w-0.5 rounded-full bg-bark" />
        Your average reply rate is {percent(average)}.
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
            diff >= 0 ? 'bg-pine-50 text-pine-700' : 'bg-berry-50 text-berry'
          }`}
        >
          {diff >= 0 ? `${diff} points above` : `${Math.abs(diff)} points below`}
        </span>
      </p>
    </div>
  )
}

const companyInitial = (name = '') => name.trim().charAt(0).toUpperCase() || '?'

/** Rename a version, swap its PDF, or delete it. */
function EditVersion({
  resume,
  onDone,
  onDeleted,
}: {
  resume: Resume
  onDone: () => void
  onDeleted: () => void
}) {
  const update = useUpdateResume(resume.id)
  const remove = useDeleteResume(resume.id)
  const [name, setName] = useState(resume.name)
  const [file, setFile] = useState<File | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [problem, setProblem] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const busy = update.isPending || remove.isPending

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const found = name.trim() ? (file && pdfProblem(file)) || '' : 'Give this version a name.'
    setProblem(found)
    if (found) {
      if (!name.trim()) nameInput.current?.focus()
      return
    }
    const changes: ResumeChanges = {}
    if (name.trim() !== resume.name) changes.name = name.trim()
    if (file) changes.file = file
    if (Object.keys(changes).length === 0) return onDone()
    update.mutate(changes, { onSuccess: onDone })
  }
  const failed = update.error ?? remove.error
  const message = problem || (failed ? errorMessage(failed, 'That didn’t work. Try again.') : '')
  const sent = resume.applications

  return (
    <form
      aria-label={`Edit ${resume.name}`}
      noValidate
      className="view-in border-y border-birch-200 bg-birch px-5 py-5 sm:px-6"
      onSubmit={save}
    >
      <div className="grid gap-5 md:grid-cols-2">
        <label className="block">
          <span className="label">Version name</span>
          <span className="field-group mt-1.5">
            <Icon name="note" size={17} className="field-icon" />
            <input
              ref={nameInput}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={80}
              aria-invalid={problem && !name.trim() ? true : undefined}
              className="field bg-birch-50"
            />
          </span>
          <span className="hint mt-1.5 block">How it shows up across JobBear.</span>
        </label>
        <div>
          <span className="label" id="replace-label">
            The PDF
          </span>
          <label className="mt-1.5 flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-dashed border-bark-400 bg-birch-50 px-3.5 py-2.5 transition-colors hover:border-bark hover:bg-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bark has-focus-visible:outline-solid">
            <Icon name="upload" size={17} className="text-bark-500" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">
                {file ? file.name : `Replace ${resume.file_name}`}
              </span>
              <span className="block text-xs text-bark-500">PDF, up to 5 MB</span>
            </span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              aria-labelledby="replace-label"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null)
                setProblem('')
              }}
              className="sr-only"
            />
          </label>
          <span className="hint mt-1.5 block">
            Uploaded the wrong file or fixed a typo? Swap it here.
          </span>
        </div>
      </div>
      <p role="alert" className="mt-4 text-sm font-medium text-berry empty:hidden">
        {message}
      </p>
      {confirming ? (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <p className="w-full text-sm text-bark-700">
            Delete {resume.name} and its PDF? This can’t be undone.
            {sent > 0 &&
              ` The ${sent === 1 ? 'application' : `${sent} applications`} you sent with it will show no resume.`}
          </p>
          <button
            type="button"
            autoFocus
            onClick={() => {
              if (!busy) remove.mutate(undefined, { onSuccess: onDeleted })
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
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            aria-disabled={busy || undefined}
            aria-busy={update.isPending || undefined}
            className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="check" size={15} />
            {update.isPending ? 'Saving…' : 'Save changes'}
          </button>
          <button type="button" onClick={onDone} className="btn-ghost">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="btn-ghost ml-auto text-berry hover:bg-berry-50 hover:text-berry"
          >
            Delete version
          </button>
        </div>
      )}
    </form>
  )
}

/** One version, up close: how it does, the applications it went out with, and editing. */
function VersionDetail({
  resume,
  average,
  onDeleted,
}: {
  resume: Resume
  average: number
  onDeleted: () => void
}) {
  const [editing, setEditing] = useState(false)
  const download = useDownloadResume()
  const applications = useApplications({ resume_id: resume.id, page_size: 100 })
  // While another version's list loads, the old rows are still there: don't show them here.
  const sentWith = applications.isPlaceholderData ? undefined : applications.data?.items
  const total = applications.isPlaceholderData ? undefined : applications.data?.total
  const tooFew = resume.applications < MIN_TO_COMPARE

  return (
    <section aria-labelledby="version-title" className="mt-6 min-w-0 overflow-hidden panel">
      <header className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
        <div className="flex min-w-0 items-start gap-4">
          <PageThumb dark={false} />
          <div className="min-w-0">
            <h2 id="version-title" className="font-display text-2xl font-bold tracking-tight">
              {resume.name}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-bark-500">
              <span className="inline-flex items-center gap-1.5">
                <Icon name="file" size={14} />
                {resume.file_name}
              </span>
              <span aria-hidden>·</span>
              <span>Updated {localDate.format(new Date(resume.updated_at))}</span>
            </p>
            <p role="alert" className="mt-2 text-sm font-medium text-berry empty:hidden">
              {download.error ? errorMessage(download.error, 'It didn’t download. Try again.') : ''}
            </p>
            {tooFew && resume.applications > 0 && (
              <p className="mt-2 text-sm text-bark-500">
                Sent fewer than {MIN_TO_COMPARE} times, so these numbers are early.
              </p>
            )}
          </div>
        </div>
        {!editing && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditing(true)} className="btn-soft">
              <Icon name="pencil" size={15} />
              Edit
            </button>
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
          </div>
        )}
      </header>

      {editing && (
        <EditVersion resume={resume} onDone={() => setEditing(false)} onDeleted={onDeleted} />
      )}

      <div className="grid gap-px bg-birch-200 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="bg-birch-50 p-5 sm:p-6">
          <h3 className="font-semibold">How {resume.name} is doing</h3>
          <p className="mt-0.5 text-sm text-bark-500">
            Of the applications you sent with it, how many got a reply and how many reached an
            interview.
          </p>
          <div className="mt-5">
            {resume.applications > 0 ? (
              <Funnel resume={resume} average={average} />
            ) : (
              <p className="text-sm text-bark-500">Nothing to count until you send it.</p>
            )}
          </div>
        </div>

        {/* Wide screens: this column takes the height of the one beside it and its list
            scrolls inside, so a long list never stretches the row and leaves a gap. */}
        <div className="flex flex-col bg-birch-50 p-5 sm:p-6">
          <h3 className="flex items-baseline justify-between gap-2 font-semibold">
            Jobs you used it for
            <span className="text-sm font-normal text-bark-500 tabular-nums">
              {total !== undefined && `${total} ${total === 1 ? 'job' : 'jobs'}`}
            </span>
          </h3>
          <p className="mt-0.5 text-sm text-bark-500">
            Every application where you sent this version. Open one to see where it stands.
          </p>
          {applications.error ? (
            <ErrorPanel
              compact
              error={applications.error}
              onRetry={() => void applications.refetch()}
              what="these applications"
            />
          ) : !sentWith ? (
            <div className="h-40" aria-busy="true" aria-label="Loading applications" />
          ) : sentWith.length > 0 ? (
            <div className="relative mt-3 flex-1 lg:min-h-56">
              <ul
                tabIndex={0}
                aria-label={`Applications sent with ${resume.name}`}
                className="-mx-2 scroll-fade divide-y divide-birch-200 overflow-y-auto rounded-control pb-6 max-lg:max-h-80 lg:absolute lg:inset-0 lg:mx-0"
              >
                {sentWith.map((app) => (
                  <li key={app.id}>
                    <Link
                      to={`/applications/${app.id}`}
                      className="group flex items-center gap-3 rounded-control px-2 py-2.5 transition-colors duration-150 hover:bg-white"
                    >
                      <span
                        aria-hidden
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-bark font-display text-sm font-bold text-birch-50"
                      >
                        {companyInitial(app.company?.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{app.position}</span>
                        <span className="block truncate text-sm text-bark-500">
                          {app.company?.name} · {plainDate.format(new Date(app.applied_at))}
                        </span>
                      </span>
                      <StatusBadge status={app.status} />
                      <Icon
                        name="chevronRight"
                        size={16}
                        className="text-bark-400 transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-3 rounded-control border border-dashed border-birch-300 px-4 py-6 text-center text-sm text-bark-500">
              No applications use this version yet. Pick it under “Resume sent” when you log one, or
              with “Edit details” on one you already have.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

const HEADER = {
  title: 'Resumes',
  description: "Every version you've sent, and which one gets replies.",
}

export default function Resumes() {
  const resumes = useResumes()
  return (
    <PageState
      isLoading={resumes.isPending}
      error={resumes.error}
      onRetry={() => void resumes.refetch()}
      isEmpty={resumes.data?.length === 0}
      skeleton={<ResumesSkeleton />}
      empty={
        <>
          <PageHeader {...HEADER} />
          <ResumesEmpty />
        </>
      }
      what="your resumes"
    >
      {resumes.data && <Versions resumes={resumes.data} />}
    </PageState>
  )
}

function headline(resumes: Resume[]): string {
  const result = compareRates(resumes)
  if (resumes.length === 1) return 'Send a second version and JobBear compares the two.'
  if (result.verdict === 'too_early') return 'Too early to tell which version works best.'
  const { best, worst } = result
  if (result.verdict === 'clear') return `${best.name} gets more replies than ${worst.name}.`
  return best.response_rate === worst.response_rate
    ? 'Your versions get replies equally often so far.'
    : `${best.name} is ahead of ${worst.name}, but it’s too early to call it better.`
}

function Versions({ resumes }: { resumes: Resume[] }) {
  const result = compareRates(resumes)
  // Only a clear winner gets the "Most replies" card; a lucky lead looks like the others.
  const best = result.verdict === 'clear' ? result.best : undefined

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = resumes.find((resume) => resume.id === selectedId) ?? best ?? resumes[0]

  const totalSent = resumes.reduce((sum, r) => sum + r.applications, 0)
  const average = totalSent === 0 ? 0 : resumes.reduce((sum, r) => sum + r.replies, 0) / totalSent

  return (
    <>
      <PageHeader
        {...HEADER}
        actions={
          <ResumeUploadButton
            label="Upload a version"
            onUploaded={(resume) => setSelectedId(resume.id)}
          />
        }
      />

      <p className="mb-6 max-w-3xl font-display text-2xl leading-snug font-bold tracking-tight text-balance sm:text-3xl">
        {headline(resumes)}
      </p>

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Resume versions">
        {resumes.map((resume) => (
          <li key={resume.id} className="h-full">
            <VersionCard
              resume={resume}
              best={resume.id === best?.id}
              selected={resume.id === selected?.id}
              onSelect={() => setSelectedId(resume.id)}
            />
          </li>
        ))}
      </ul>

      {selected && (
        <VersionDetail
          key={selected.id}
          resume={selected}
          average={average}
          onDeleted={() => setSelectedId(null)}
        />
      )}

      <Panel
        title="Side by side"
        icon="chart"
        description={`Versions sent fewer than ${MIN_TO_COMPARE} times are too new to judge.`}
        className="mt-6"
      >
        <RateTable
          labelHeader="Resume"
          ariaLabel="Response and interview rate by resume version"
          rows={resumes.map((resume) => ({
            ...resume,
            label: resume.name,
            hint: resume.applications < MIN_TO_COMPARE ? 'Too few sends to compare yet' : undefined,
          }))}
        />
      </Panel>
    </>
  )
}
