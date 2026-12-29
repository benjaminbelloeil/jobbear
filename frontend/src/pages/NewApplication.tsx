import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import BearMark from '../components/BearMark'
import AutoTextarea from '../components/form/AutoTextarea'
import DatePicker from '../components/form/DatePicker'
import Select from '../components/form/Select'
import Icon, { type IconName } from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import ResumePicker from '../components/resume/ResumePicker'
import { SOURCE_LABELS } from '../components/statusStyles'
import { useCompanies } from '../hooks/useApplications'
import { useCreateApplication, useCreateCompany } from '../hooks/useMutations'
import { usePostingLookup } from '../hooks/usePostingLookup'
import { useResumes } from '../hooks/useResumes'
import {
  type ApplicationFormErrors,
  type ApplicationFormValues,
  emptyApplicationForm,
  LIMITS,
  toCreateBody,
  validateApplication,
} from '../lib/applicationForm'
import { errorMessage, fieldErrors, hasStatus } from '../lib/apiErrors'
import { clearClippedJob, clippedJob } from '../lib/clippedJob'
import { linkedInDescription, plain } from '../lib/copiedPosting'
import { canReadPosting } from '../lib/postingLink'
import { linkHost } from '../lib/webLink'
import { APPLICATION_SOURCES, type ApplicationSource } from '../types'

// What happens to an application after it's saved, in order. Shown beside the form so the
// user knows they won't have to keep it up to date by hand.
const NEXT_STEPS: { icon: IconName; title: string; detail: string }[] = [
  {
    icon: 'check',
    title: 'Saved as Applied',
    detail: 'With today’s date, unless you pick another.',
  },
  {
    icon: 'mail',
    title: 'JobBear watches your inbox',
    detail: 'Replies, assessment invites and interview dates update it on their own.',
  },
  {
    icon: 'hourglass',
    title: 'Silence gets noticed',
    detail: 'It’s marked ghosted after the wait you set in Settings. You can undo it.',
  },
]

/** The company select's value for one read from a link: it is created when you save. */
const NEW_COMPANY = 'new'

const optional = <span className="font-normal text-bark-500">(optional)</span>

/** Field order on the page, so focus goes to the first field that needs fixing. */
const FIELD_ORDER: (keyof ApplicationFormValues)[] = [
  'job_url',
  'company_id',
  'position',
  'location',
  'posting_text',
  'source',
  'applied_at',
  'notes',
]

/** The form's first values: empty, or filled in by the browser extension. */
function startingValues(): { values: ApplicationFormValues; company: string; clipped: boolean } {
  const values = emptyApplicationForm()
  const job = clippedJob()
  if (!job) return { values, company: '', clipped: false }
  const { company, ...fields } = job
  return {
    values: {
      ...values,
      ...fields,
      company_id: company ? NEW_COMPANY : '',
      source: /(^|\.)linkedin\.com$/.test(linkHost(job.job_url)) ? 'LINKEDIN' : values.source,
    },
    company,
    clipped: true,
  }
}

/** The error under a text field, linked to it for screen readers. */
function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <span id={id} className="field-error">
      {message}
    </span>
  )
}

export default function NewApplication() {
  const navigate = useNavigate()
  const companies = useCompanies()
  const createApplication = useCreateApplication()
  const createCompany = useCreateCompany()

  const lookup = usePostingLookup()
  const resumes = useResumes()

  const [start] = useState(startingValues)
  const [values, setValues] = useState(start.values)
  const [newCompany, setNewCompany] = useState(start.company)
  // What the last link filled in. A second link may replace that, never what you typed.
  const filled = useRef<Partial<ApplicationFormValues>>(start.clipped ? start.values : {})
  const pasting = useRef(false)
  const [errors, setErrors] = useState<ApplicationFormErrors>({})
  const [addingCompany, setAddingCompany] = useState(false)
  const [companyName, setCompanyName] = useState('')
  const formRef = useRef<HTMLFormElement>(null)

  /** Change one field; its error goes away as soon as you touch it. */
  const set = <K extends keyof ApplicationFormValues>(key: K, value: ApplicationFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }

  /** Show errors and move focus to the first field that has one. */
  const showErrors = (found: ApplicationFormErrors) => {
    setErrors(found)
    const first = FIELD_ORDER.find((field) => found[field])
    if (first) formRef.current?.querySelector<HTMLElement>(`#${first}`)?.focus()
  }

  /** Fill the empty fields from a posting link. Nothing is saved until you save the form. */
  const fillFrom = (link: string) => {
    if (lookup.isPending) return
    lookup.mutate(link.trim(), {
      onSuccess: (posting) => {
        const found: Partial<ApplicationFormValues> = {
          company_id: posting.company_id ? String(posting.company_id) : NEW_COMPANY,
          position: posting.position,
          location: posting.location ?? '',
          remote: posting.remote,
          posting_text: posting.posting_text ?? '',
        }
        const last = filled.current
        filled.current = found
        if (!posting.company_id) setNewCompany(posting.company)
        setErrors({})
        setValues((current) => {
          const open = Object.entries(found).filter(([key]) => {
            const now = current[key as keyof ApplicationFormValues]
            return !now || now === last[key as keyof ApplicationFormValues]
          })
          return { ...current, ...Object.fromEntries(open) }
        })
      },
    })
  }

  // The extension read the page; a link JobBear can read itself fills in what that missed.
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !start.clipped) return
    started.current = true
    clearClippedJob()
    const { job_url, posting_text } = start.values
    if (!posting_text && canReadPosting(job_url)) fillFrom(job_url)
  })

  // The extension only knows the company's name; it may be one you already have.
  const known = companies.data?.find((company) => plain(company.name) === plain(newCompany))
  const companyId =
    values.company_id === NEW_COMPANY && known ? String(known.id) : values.company_id

  // Until you pick one, the form shows your default. While the list loads it stays null, and
  // the server records the default by itself.
  const defaultResume = resumes.data?.find((resume) => resume.is_default)
  const resumeId =
    values.resume_id ?? (resumes.data ? String(defaultResume?.id ?? '') : values.resume_id)

  const saving =
    createApplication.isPending || (companyId === NEW_COMPANY && createCompany.isPending)

  const create = (company_id: string) =>
    createApplication.mutate(toCreateBody({ ...values, company_id, resume_id: resumeId }), {
      onSuccess: (app) => navigate(`/applications/${app.id}`),
      // A 422 from the server: put each message next to its field.
      onError: (error) => showErrors(fieldErrors(error)),
    })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // A second click or Enter while saving does nothing (no duplicate applications).
    if (saving) return
    const found = validateApplication(values)
    if (Object.values(found).some(Boolean)) return showErrors(found)
    if (companyId !== NEW_COMPANY) return create(companyId)
    createCompany.mutate(
      { name: newCompany },
      {
        onSuccess: (company) => {
          // Kept, so trying again after a failed save doesn't create the company twice.
          set('company_id', String(company.id))
          create(String(company.id))
        },
      },
    )
  }

  const addCompany = () => {
    const name = companyName.trim()
    if (!name || createCompany.isPending) return
    createCompany.mutate(
      { name },
      {
        onSuccess: (company) => {
          set('company_id', String(company.id))
          setAddingCompany(false)
          setCompanyName('')
        },
      },
    )
  }
  // Enter in the company name adds the company instead of submitting the whole form.
  const onCompanyKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      addCompany()
    }
    if (event.key === 'Escape') setAddingCompany(false)
  }

  // Field errors are shown by their fields; anything else (404 company, 500, offline) here.
  // A 422 about a field this form doesn't show would otherwise fail silently.
  const shownByField = Object.keys(fieldErrors(createApplication.error)).some((key) =>
    FIELD_ORDER.includes(key as keyof ApplicationFormValues),
  )
  const submitError =
    createApplication.error && !shownByField
      ? errorMessage(createApplication.error, 'The application wasn’t saved. Try again.')
      : null
  const companyError = createCompany.error
    ? hasStatus(createCompany.error, 409)
      ? 'That company is already in the list. Pick it above.'
      : errorMessage(createCompany.error, 'The company wasn’t added. Try again.')
    : undefined
  const describe = (field: keyof ApplicationFormValues) =>
    errors[field] ? `${field}-error` : undefined

  return (
    <>
      <Link
        to="/applications"
        className="inline-flex items-center gap-1 rounded-control text-sm text-bark-500 hover:text-bark"
      >
        <Icon name="chevronLeft" size={16} />
        All applications
      </Link>
      <div className="mt-3">
        <PageHeader
          title="New application"
          description="Log it once. JobBear keeps it up to date from your email after that."
        />
      </div>

      <form
        ref={formRef}
        noValidate
        onSubmit={handleSubmit}
        className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div className="space-y-6">
          <Panel title="The role" icon="briefcase" description="What you applied to.">
            {/* A container, so the company row lays out by the panel's width, not the window's:
                at 1024px the panel is narrow even though the screen is wide. */}
            <div className="@container grid gap-5 sm:grid-cols-2">
              <div className="block sm:col-span-2">
                <label htmlFor="job_url" className="label">
                  Job posting link {optional}
                </label>
                <span className="field-group mt-1.5">
                  <Icon name="link" size={17} className="field-icon" />
                  <input
                    id="job_url"
                    type="url"
                    name="job_url"
                    placeholder="https://"
                    maxLength={LIMITS.job_url}
                    value={values.job_url}
                    onPaste={() => {
                      pasting.current = true
                    }}
                    onChange={(event) => {
                      const link = event.target.value
                      set('job_url', link)
                      lookup.reset()
                      // A pasted link is complete; a typed one waits for the button.
                      if (pasting.current && canReadPosting(link)) fillFrom(link)
                      pasting.current = false
                    }}
                    aria-invalid={errors.job_url ? true : undefined}
                    aria-describedby={`job_url-help ${describe('job_url') ?? ''}`}
                    className="field"
                  />
                </span>
                <FieldError id="job_url-error" message={errors.job_url} />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p id="job_url-help" role="status" className="hint">
                    {lookup.isPending
                      ? 'Reading the posting…'
                      : lookup.data
                        ? `Filled in the empty fields from ${lookup.data.site}. Check them before you save.`
                        : lookup.error
                          ? errorMessage(
                              lookup.error,
                              'The posting didn’t load. Try again, or paste the description.',
                            )
                          : start.clipped
                            ? 'Filled in from the page you were on. Check it before you save.'
                            : 'Paste a Greenhouse, Lever, Ashby, Workable or SmartRecruiters link and JobBear fills in the rest.'}
                  </p>
                  {canReadPosting(values.job_url) && !lookup.isPending && !lookup.data && (
                    <button
                      type="button"
                      onClick={() => fillFrom(values.job_url)}
                      className="btn-soft"
                    >
                      <Icon name="download" size={15} />
                      {lookup.error ? 'Try again' : 'Fill in from link'}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:col-span-2 @md:flex-row @md:items-start">
                <Select
                  id="company_id"
                  searchable
                  name="company_id"
                  label="Company"
                  icon="building"
                  placeholder={companies.isPending ? 'Loading companies…' : 'Choose a company'}
                  emptyText="No companies yet. Add one to get started."
                  value={companyId}
                  onChange={(value) => set('company_id', value)}
                  options={[
                    ...(newCompany && !known
                      ? [
                          {
                            value: NEW_COMPANY,
                            label: newCompany,
                            hint: 'New, added when you save',
                          },
                        ]
                      : []),
                    ...(companies.data ?? []).map((company) => ({
                      value: String(company.id),
                      label: company.name,
                    })),
                  ]}
                  error={
                    errors.company_id ??
                    (companyId === NEW_COMPANY && !addingCompany ? companyError : undefined)
                  }
                  className="flex-1"
                />
                {!addingCompany && (
                  <button
                    type="button"
                    onClick={() => setAddingCompany(true)}
                    // Lines up with the select's box (below its label), even when an error
                    // under the select makes the row taller.
                    className="btn-soft min-h-11 shrink-0 self-start @md:mt-[1.625rem]"
                  >
                    <Icon name="plus" size={16} />
                    Add a company
                  </button>
                )}
              </div>
              {addingCompany && (
                <div className="sm:col-span-2">
                  <label htmlFor="new-company" className="label">
                    New company
                  </label>
                  <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                    <span className="field-group flex-1">
                      <Icon name="building" size={17} className="field-icon" />
                      <input
                        id="new-company"
                        autoFocus
                        maxLength={200}
                        placeholder="Northwind Labs"
                        value={companyName}
                        onChange={(event) => {
                          setCompanyName(event.target.value)
                          createCompany.reset()
                        }}
                        onKeyDown={onCompanyKey}
                        aria-invalid={companyError ? true : undefined}
                        aria-describedby={companyError ? 'new-company-error' : undefined}
                        className="field"
                      />
                    </span>
                    <button
                      type="button"
                      onClick={addCompany}
                      aria-disabled={createCompany.isPending || !companyName.trim() || undefined}
                      className="btn-primary min-h-11 shrink-0 aria-disabled:opacity-60"
                    >
                      {createCompany.isPending ? 'Adding…' : 'Add'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingCompany(false)}
                      className="btn-ghost min-h-11 shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                  <FieldError id="new-company-error" message={companyError} />
                </div>
              )}
              <div className="block sm:col-span-2">
                <label htmlFor="position" className="label">
                  Position
                </label>
                <span className="field-group mt-1.5">
                  <Icon name="briefcase" size={17} className="field-icon" />
                  <input
                    id="position"
                    name="position"
                    required
                    maxLength={LIMITS.position}
                    placeholder="Backend Engineer Intern"
                    value={values.position}
                    onChange={(event) => set('position', event.target.value)}
                    aria-invalid={errors.position ? true : undefined}
                    aria-describedby={describe('position')}
                    className="field"
                  />
                </span>
                <FieldError id="position-error" message={errors.position} />
              </div>
              <div className="block">
                <label htmlFor="location" className="label">
                  Location {optional}
                </label>
                <span className="field-group mt-1.5">
                  <Icon name="pin" size={17} className="field-icon" />
                  <input
                    id="location"
                    name="location"
                    placeholder="Zürich"
                    maxLength={LIMITS.location}
                    value={values.location}
                    onChange={(event) => set('location', event.target.value)}
                    aria-invalid={errors.location ? true : undefined}
                    aria-describedby={describe('location')}
                    className="field"
                  />
                </span>
                <FieldError id="location-error" message={errors.location} />
              </div>
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 self-end rounded-control border border-birch-300 bg-birch px-3.5 transition-colors hover:border-bark-400 has-checked:border-honey-600 has-checked:bg-honey-50/60">
                <span className="text-sm font-semibold text-bark-700">Remote</span>
                <input
                  type="checkbox"
                  name="remote"
                  checked={values.remote}
                  onChange={(event) => set('remote', event.target.checked)}
                  className="switch"
                />
              </label>
            </div>
          </Panel>

          <Panel
            title="The posting"
            icon="file"
            description="Postings often come down before they reply. Keep a copy here."
          >
            <label htmlFor="posting_text" className="label">
              Job description {optional}
            </label>
            <AutoTextarea
              id="posting_text"
              name="posting_text"
              minRows={6}
              value={values.posting_text}
              onChange={(event) => set('posting_text', event.target.value)}
              onPaste={(event) => {
                const found = linkedInDescription(event.clipboardData.getData('text/plain'))
                if (!found) return
                event.preventDefault()
                set('posting_text', found)
              }}
              aria-invalid={errors.posting_text ? true : undefined}
              aria-describedby={describe('posting_text')}
              placeholder="Paste the description, or a whole LinkedIn job page: JobBear keeps only the description."
              className="mt-1.5 field max-h-128 overflow-y-auto leading-relaxed"
            />
            <FieldError id="posting_text-error" message={errors.posting_text} />
          </Panel>

          <Panel title="Notes" icon="note" description="Only you see these.">
            <label className="block">
              <span className="sr-only">Notes</span>
              <AutoTextarea
                id="notes"
                name="notes"
                value={values.notes}
                onChange={(event) => set('notes', event.target.value)}
                minRows={3}
                placeholder="Who referred you, what the team works on, what to ask."
                className="field leading-relaxed"
              />
            </label>
          </Panel>
        </div>

        {/* Wide screens: one column that stays in view, so the save button is always there.
          It takes its natural height: every step is visible, nothing scrolls inside it. */}
        <div className="flex flex-col gap-6 lg:sticky lg:top-6">
          <Panel title="How you applied" icon="send" description="Feeds your stats by channel.">
            <div className="space-y-5">
              <Select
                id="source"
                name="source"
                label="Source"
                value={values.source}
                onChange={(value) => set('source', value as ApplicationSource)}
                options={APPLICATION_SOURCES.map((source) => ({
                  value: source,
                  label: SOURCE_LABELS[source],
                }))}
              />
              <DatePicker
                id="applied_at"
                name="applied_at"
                label="Applied on"
                required
                value={values.applied_at}
                onChange={(value) => set('applied_at', value)}
                error={errors.applied_at}
              />
              <ResumePicker
                id="resume_id"
                value={resumeId ?? ''}
                onChange={(value) => set('resume_id', value)}
              />
            </div>
          </Panel>

          <section aria-labelledby="next-title" className="rounded-panel bg-bark p-6 text-birch-50">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-birch">
                <BearMark size={32} />
              </span>
              <h2 id="next-title" className="text-lg font-bold tracking-tight">
                What happens next
              </h2>
            </div>
            {/* A short timeline: a thread joins the steps so they read as one sequence. */}
            <ol className="mt-5">
              {NEXT_STEPS.map((step, index) => (
                <li key={step.title} className="relative flex gap-3 pb-4 last:pb-0">
                  {index < NEXT_STEPS.length - 1 && (
                    <span
                      aria-hidden
                      className="absolute top-8 bottom-0 left-3.5 w-px -translate-x-1/2 bg-birch/15"
                    />
                  )}
                  <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full bg-honey/15 text-honey ring-1 ring-honey/30 ring-inset">
                    <Icon name={step.icon} size={15} />
                  </span>
                  <span>
                    <span className="block font-semibold">{step.title}</span>
                    <span className="mt-0.5 block text-sm leading-relaxed text-birch-300">
                      {step.detail}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
            <p role="alert" className="mt-5 text-sm text-honey empty:hidden">
              {submitError}
            </p>
            <div className="mt-6 space-y-2">
              <button
                type="submit"
                aria-disabled={saving || undefined}
                aria-busy={saving || undefined}
                className="btn-honey w-full py-3 text-base aria-disabled:cursor-wait aria-disabled:opacity-70"
              >
                <Icon name="check" size={18} />
                {saving ? 'Saving…' : 'Save application'}
              </button>
              <Link
                to="/applications"
                className="btn w-full text-birch-300 hover:bg-birch/10 hover:text-birch-50"
              >
                Cancel
              </Link>
            </div>
          </section>
        </div>
      </form>
    </>
  )
}
