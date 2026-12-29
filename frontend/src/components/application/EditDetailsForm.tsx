import { type FormEvent, useRef, useState } from 'react'

import { useCompanies } from '../../hooks/useApplications'
import { useUpdateApplication } from '../../hooks/useMutations'
import { errorMessage, fieldErrors } from '../../lib/apiErrors'
import {
  type ApplicationFormErrors,
  type ApplicationFormValues,
  LIMITS,
  toCreateBody,
  validateApplication,
} from '../../lib/applicationForm'
import { APPLICATION_SOURCES, type Application, type ApplicationSource } from '../../types'
import DatePicker from '../form/DatePicker'
import Select from '../form/Select'
import Icon from '../Icon'
import Panel from '../Panel'
import ResumePicker from '../resume/ResumePicker'
import { SOURCE_LABELS } from '../statusStyles'

const FIELD_ORDER: (keyof ApplicationFormValues)[] = [
  'position',
  'company_id',
  'applied_at',
  'location',
  'source',
  'job_url',
]

function valuesFrom(app: Application): ApplicationFormValues {
  return {
    company_id: String(app.company_id),
    position: app.position,
    job_url: app.job_url ?? '',
    location: app.location ?? '',
    remote: app.remote,
    source: app.source,
    applied_at: app.applied_at.slice(0, 10),
    notes: app.notes ?? '',
    resume_id: app.resume_id === null ? '' : String(app.resume_id),
    posting_text: app.posting_text ?? '',
  }
}

/**
 * Fix details that came in wrong: PATCH /applications/{id}. It never touches the status, so
 * it writes no history row. Same checks as the New application form.
 */
export default function EditDetailsForm({ app, onDone }: { app: Application; onDone: () => void }) {
  const update = useUpdateApplication(app.id)
  const companies = useCompanies()
  const [values, setValues] = useState(() => valuesFrom(app))
  const [errors, setErrors] = useState<ApplicationFormErrors>({})
  const formRef = useRef<HTMLFormElement>(null)

  const set = <K extends keyof ApplicationFormValues>(key: K, value: ApplicationFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }
  const showErrors = (found: ApplicationFormErrors) => {
    setErrors(found)
    const first = FIELD_ORDER.find((field) => found[field])
    if (first) formRef.current?.querySelector<HTMLElement>(`#edit-${first}`)?.focus()
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (update.isPending) return
    const found = validateApplication(values)
    if (Object.values(found).some(Boolean)) return showErrors(found)
    // Notes and the posting have their own panels and save buttons: not part of this change.
    const { notes: _notes, posting_text: _posting, ...changes } = toCreateBody(values)
    void _notes
    void _posting
    update.mutate(changes, { onSuccess: onDone, onError: (e) => showErrors(fieldErrors(e)) })
  }

  const describe = (field: keyof ApplicationFormValues) =>
    errors[field] ? `edit-${field}-error` : undefined
  const fieldError = (field: keyof ApplicationFormValues) =>
    errors[field] ? (
      <span id={`edit-${field}-error`} className="field-error">
        {errors[field]}
      </span>
    ) : null
  // A 422 about a field this form doesn't show would otherwise fail silently.
  const shownByField = Object.keys(fieldErrors(update.error)).some((key) =>
    FIELD_ORDER.includes(key as keyof ApplicationFormValues),
  )
  const otherError =
    update.error && !shownByField
      ? errorMessage(update.error, 'Your changes weren’t saved. Try again.')
      : ''

  return (
    <Panel
      title="Edit details"
      description="Fix anything that came in wrong. The status and its history stay as they are."
      className="view-in ring-2 ring-honey/40"
    >
      <form ref={formRef} noValidate onSubmit={handleSubmit}>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="block sm:col-span-2">
            <label htmlFor="edit-position" className="label">
              Position
            </label>
            <span className="field-group mt-1.5">
              <Icon name="briefcase" size={17} className="field-icon" />
              <input
                id="edit-position"
                required
                maxLength={LIMITS.position}
                value={values.position}
                onChange={(event) => set('position', event.target.value)}
                aria-invalid={errors.position ? true : undefined}
                aria-describedby={describe('position')}
                className="field"
              />
            </span>
            {fieldError('position')}
          </div>
          <Select
            id="edit-company_id"
            searchable
            label="Company"
            icon="building"
            value={values.company_id}
            onChange={(value) => set('company_id', value)}
            options={(companies.data ?? []).map((company) => ({
              value: String(company.id),
              label: company.name,
            }))}
            error={errors.company_id}
          />
          <DatePicker
            id="edit-applied_at"
            label="Applied on"
            required
            value={values.applied_at}
            onChange={(value) => set('applied_at', value)}
            error={errors.applied_at}
          />
          <div className="block">
            <label htmlFor="edit-location" className="label">
              Location
            </label>
            <span className="field-group mt-1.5">
              <Icon name="pin" size={17} className="field-icon" />
              <input
                id="edit-location"
                maxLength={LIMITS.location}
                value={values.location}
                onChange={(event) => set('location', event.target.value)}
                aria-invalid={errors.location ? true : undefined}
                aria-describedby={describe('location')}
                className="field"
              />
            </span>
            {fieldError('location')}
          </div>
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 self-end rounded-control border border-birch-300 bg-birch px-3.5 transition-colors hover:border-bark-400 has-checked:border-honey-600 has-checked:bg-honey-50/60">
            <span className="text-sm font-semibold text-bark-700">Remote</span>
            <input
              type="checkbox"
              checked={values.remote}
              onChange={(event) => set('remote', event.target.checked)}
              className="switch"
            />
          </label>
          <Select
            id="edit-source"
            label="Source"
            value={values.source}
            onChange={(value) => set('source', value as ApplicationSource)}
            options={APPLICATION_SOURCES.map((source) => ({
              value: source,
              label: SOURCE_LABELS[source],
            }))}
          />
          <ResumePicker
            id="edit-resume_id"
            value={values.resume_id ?? ''}
            onChange={(value) => set('resume_id', value)}
          />
          <div className="block sm:col-span-2">
            <label htmlFor="edit-job_url" className="label">
              Job posting link
            </label>
            <span className="field-group mt-1.5">
              <Icon name="link" size={17} className="field-icon" />
              <input
                id="edit-job_url"
                type="url"
                maxLength={LIMITS.job_url}
                value={values.job_url}
                onChange={(event) => set('job_url', event.target.value)}
                placeholder="https://"
                aria-invalid={errors.job_url ? true : undefined}
                aria-describedby={describe('job_url')}
                className="field"
              />
            </span>
            {fieldError('job_url')}
          </div>
        </div>
        <p role="alert" className="mt-4 text-sm font-medium text-berry empty:hidden">
          {otherError}
        </p>
        <div className="mt-6 flex flex-wrap gap-2 border-t border-birch-200 pt-5">
          <button
            type="submit"
            aria-disabled={update.isPending || undefined}
            aria-busy={update.isPending || undefined}
            className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="check" size={15} />
            {update.isPending ? 'Saving…' : 'Save changes'}
          </button>
          <button type="button" onClick={onDone} className="btn-ghost">
            Cancel
          </button>
        </div>
      </form>
    </Panel>
  )
}
