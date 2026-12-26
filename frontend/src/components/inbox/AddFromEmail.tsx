import { type FormEvent, useId, useState } from 'react'

import { useAddFromEmail } from '../../hooks/useMutations'
import { errorMessage, hasStatus } from '../../lib/apiErrors'
import type { Email } from '../../types'
import DatePicker from '../form/DatePicker'
import Icon from '../Icon'

const pad = (n: number) => String(n).padStart(2, '0')
/** The local day of a moment, as YYYY-MM-DD. */
function localDay(day: Date) {
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

/**
 * Add the application an email is about, with what the AI read already filled in. The user
 * only completes what the email didn't say.
 */
export default function AddFromEmail({ email, onDone }: { email: Email; onDone?: () => void }) {
  const add = useAddFromEmail()
  const id = useId()
  const [company, setCompany] = useState(email.company_guess ?? '')
  const [position, setPosition] = useState(email.position_guess ?? '')
  const [location, setLocation] = useState(email.location_guess ?? '')
  const [appliedAt, setAppliedAt] = useState(() =>
    // An unfinished application is sent when the user finishes it, not when the email came.
    localDay(email.unfinished ? new Date() : new Date(email.received_at)),
  )
  const [tried, setTried] = useState(false)
  const missing = { company: !company.trim(), position: !position.trim() }

  /** `finished` only matters for an email that says the application isn't. */
  const send = (finished?: boolean) => {
    if (add.isPending) return
    if (missing.company || missing.position) {
      setTried(true)
      document.getElementById(`${id}-${missing.company ? 'company' : 'position'}`)?.focus()
      return
    }
    add.mutate(
      {
        emailId: email.id,
        body: {
          company,
          position,
          location: location || null,
          applied_at: appliedAt || null,
          finished,
        },
      },
      { onSuccess: onDone },
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    // The Enter key gives the careful answer: an unfinished one stays on the list.
    send(email.unfinished ? false : undefined)
  }
  const adding = (finished: boolean) => add.isPending && add.variables.body.finished === finished

  const field = (
    name: 'company' | 'position' | 'location',
    label: string,
    value: string,
    set: (value: string) => void,
    maxLength: number,
    problem?: string,
  ) => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${name}`} className="label">
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        value={value}
        maxLength={maxLength}
        onChange={(event) => set(event.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-${name}-error` : undefined}
        className="mt-1 field w-full"
      />
      {problem && (
        <p id={`${id}-${name}-error`} className="field-error">
          {problem}
        </p>
      )}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <div className="grid gap-3 @lg:grid-cols-2">
        {field(
          'company',
          'Company',
          company,
          setCompany,
          200,
          tried && missing.company ? 'Add the company’s name.' : undefined,
        )}
        {field(
          'position',
          'Role',
          position,
          setPosition,
          300,
          tried && missing.position ? 'Add the job title.' : undefined,
        )}
        {field('location', 'Location (optional)', location, setLocation, 200)}
        <DatePicker label="Applied on" value={appliedAt} onChange={setAppliedAt} required />
      </div>
      {email.unfinished ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            aria-disabled={add.isPending || undefined}
            aria-busy={adding(false) || undefined}
            className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="hourglass" size={16} />
            {adding(false) ? 'Adding…' : 'Add it, I’ll finish it later'}
          </button>
          <button
            type="button"
            onClick={() => send(true)}
            aria-disabled={add.isPending || undefined}
            aria-busy={adding(true) || undefined}
            className="btn-soft aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            <Icon name="check" size={16} />
            {adding(true) ? 'Adding…' : 'I finished it, add as Applied'}
          </button>
        </div>
      ) : (
        <button
          type="submit"
          aria-disabled={add.isPending || undefined}
          aria-busy={add.isPending || undefined}
          className="btn-primary aria-disabled:cursor-wait aria-disabled:opacity-70"
        >
          <Icon name="plus" size={16} />
          {add.isPending ? 'Adding…' : 'Add application'}
        </button>
      )}
      <p role="alert" className="text-sm font-medium text-berry empty:hidden">
        {add.error
          ? hasStatus(add.error, 409)
            ? 'This email was already handled. Refreshing the inbox…'
            : errorMessage(add.error, 'It wasn’t added. Try again.')
          : ''}
      </p>
    </form>
  )
}
