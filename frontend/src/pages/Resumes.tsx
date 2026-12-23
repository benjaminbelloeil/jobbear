import { useState } from 'react'
import { Link } from 'react-router-dom'

import RateTable from '../components/charts/RateTable'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import { DefaultSwitch, ResumeActions, ResumeName } from '../components/resume/ResumeControls'
import ResumeDocument from '../components/resume/ResumeDocument'
import ResumePage from '../components/resume/ResumePage'
import ResumeUploadButton from '../components/resume/ResumeUploadButton'
import { ResumesEmpty } from '../components/states/empties'
import ErrorPanel from '../components/states/ErrorPanel'
import PageState from '../components/states/PageState'
import { ResumesSkeleton } from '../components/states/skeletons'
import StatusBadge from '../components/StatusBadge'
import { useApplications } from '../hooks/useApplications'
import { useResumes } from '../hooks/useResumes'
import { compareRates, MIN_TO_COMPARE } from '../lib/evidence'
import type { Resume } from '../types'

const plainDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const percent = (rate: number) => `${Math.round(rate * 100)}%`

/** One version on the shelf: its first page, its name, and how often it gets a reply. */
function ShelfItem({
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
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className="group flex w-36 flex-col rounded-control text-left sm:w-44"
    >
      <span
        className={`block aspect-[8.5/11] w-full overflow-hidden rounded-md bg-white transition duration-200 ease-arrive group-hover:-translate-y-1 motion-reduce:transform-none ${
          selected
            ? 'shadow-[0_18px_32px_-18px_rgba(42,31,25,0.7)] ring-3 ring-honey'
            : 'shadow-[0_10px_20px_-14px_rgba(42,31,25,0.6)] ring-1 ring-birch-300'
        }`}
      >
        <ResumePage resume={resume} width={176} decorative />
      </span>
      <span className="mt-3 block w-full truncate font-semibold">{resume.name}</span>
      <span className="block text-sm text-bark-500 tabular-nums">
        {resume.applications === 0
          ? 'Not sent yet'
          : `${percent(resume.response_rate)} replies, ${resume.applications} sent`}
      </span>
      {(resume.is_default || best) && (
        <span className="mt-2 flex flex-wrap gap-1.5">
          {resume.is_default && (
            <span className="rounded-full bg-bark px-2.5 py-0.5 text-xs font-semibold text-birch-50">
              Default
            </span>
          )}
          {best && (
            <span className="rounded-full bg-honey px-2.5 py-0.5 text-xs font-semibold text-bark">
              Most replies
            </span>
          )}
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

/** One version, up close: the PDF on one side, everything about it on the other. */
function VersionDetail({
  resume,
  average,
  onDeleted,
}: {
  resume: Resume
  average: number
  onDeleted: () => void
}) {
  return (
    <section
      aria-labelledby="version-title"
      className="mt-6 grid min-w-0 overflow-clip panel lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
    >
      <div className="border-b border-birch-200 bg-birch-200/50 p-5 sm:p-8 lg:border-r lg:border-b-0">
        {/* Stays in view while the longer side scrolls. */}
        <div className="lg:sticky lg:top-8">
          <ResumeDocument resume={resume} />
        </div>
      </div>
      <div className="min-w-0 space-y-8 p-5 sm:p-8">
        <div className="space-y-5">
          <ResumeName resume={resume}>
            <p className="mt-1 text-sm text-bark-500">
              {resume.file_name}, updated {localDate.format(new Date(resume.updated_at))}
            </p>
          </ResumeName>
          <ResumeActions resume={resume} onDeleted={onDeleted} />
          <DefaultSwitch resume={resume} />
        </div>
        <div>
          <h3 className="font-semibold">How it’s doing</h3>
          {resume.applications > 0 ? (
            <>
              <p className="mt-0.5 mb-5 text-sm text-bark-500">
                {resume.applications < MIN_TO_COMPARE
                  ? `Sent fewer than ${MIN_TO_COMPARE} times, so these numbers are early.`
                  : 'Of the applications you sent with it, how many got an answer.'}
              </p>
              <Funnel resume={resume} average={average} />
            </>
          ) : (
            <p className="mt-0.5 text-sm text-bark-500">Nothing to count until you send it.</p>
          )}
        </div>
        <SentWith resume={resume} />
      </div>
    </section>
  )
}

/** The applications this version went out with. */
function SentWith({ resume }: { resume: Resume }) {
  const applications = useApplications({ resume_id: resume.id, page_size: 100 })
  // While another version's list loads, the old rows are still there: don't show them here.
  const page = applications.isPlaceholderData ? undefined : applications.data
  return (
    <div>
      <h3 className="flex items-baseline justify-between gap-2 font-semibold">
        Jobs you used it for
        <span className="text-sm font-normal text-bark-500 tabular-nums">
          {page && `${page.total} ${page.total === 1 ? 'job' : 'jobs'}`}
        </span>
      </h3>
      {applications.error ? (
        <ErrorPanel
          compact
          error={applications.error}
          onRetry={() => void applications.refetch()}
          what="these applications"
        />
      ) : !page ? (
        <div className="h-40" aria-busy="true" aria-label="Loading applications" />
      ) : page.items.length > 0 ? (
        <ul
          tabIndex={0}
          aria-label={`Applications sent with ${resume.name}`}
          className="-mx-2 mt-3 max-h-80 scroll-fade divide-y divide-birch-200 overflow-y-auto rounded-control pb-6"
        >
          {page.items.map((app) => (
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
                    {app.company?.name}, {plainDate.format(new Date(app.applied_at))}
                  </span>
                </span>
                <StatusBadge status={app.status} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-0.5 text-sm text-bark-500">
          None yet. Turn on “Use for new applications”, or pick it under “Edit details” on an
          application you already have.
        </p>
      )}
    </div>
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
  const selected =
    resumes.find((resume) => resume.id === selectedId) ??
    resumes.find((resume) => resume.is_default) ??
    best ??
    resumes[0]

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

      {/* Padding inside the scroller, so the ring and the lift on hover aren't cut off. */}
      <ul
        className="-mx-2 flex snap-x gap-5 overflow-x-auto px-2 pt-2 pb-4"
        aria-label="Resume versions"
      >
        {resumes.map((resume) => (
          <li key={resume.id} className="shrink-0 snap-start scroll-mx-2">
            <ShelfItem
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
