import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import {
  asLocal,
  dateLabel,
  dayLabel,
  momentOf,
  timeLabel,
  titleOf,
  toDay,
  toMoment,
  toTime,
} from '../../lib/calendar'
import type { CalendarAnswer, CalendarQuestion } from '../../types'
import DatePicker from '../form/DatePicker'

const REASONS: Record<CalendarQuestion['doubt'], string> = {
  UNKNOWN_SENDER: 'JobBear doesn’t know this sender, so check that the email is real.',
  NO_TIME_ZONE: 'The email doesn’t say which time zone, so this is read as your own time.',
  UNCLEAR_DAY: 'The day in the email can be read in more than one way.',
  SEVERAL: 'The email offers several times. Add the one you picked.',
  PAST: 'This date was already over when the email arrived.',
  DIFFERENT_TIME: 'This email gives another time than your calendar.',
  UNDONE: 'You undid the status change this email made, so its date came off your calendar too.',
}

// Not `disabled`: that would drop the keyboard focus, and a failed save needs it back.
const waiting = 'aria-disabled:cursor-wait aria-disabled:opacity-60'

interface DateQuestionsProps {
  questions: CalendarQuestion[]
  onAnswer: (answer: CalendarAnswer, question: CalendarQuestion) => void
  /** An answer is being saved. The page takes one at a time. */
  busy: boolean
  failedId?: number
  error: string
}

/** Dates JobBear isn't sure about. They stay off the week until the user says yes. */
export default function DateQuestions({
  questions,
  onAnswer,
  busy,
  failedId,
  error,
}: DateQuestionsProps) {
  if (questions.length === 0) return null
  return (
    <section aria-labelledby="questions-title" className="mb-6 panel">
      <header className="border-b border-birch-200 px-4 py-4 sm:px-6">
        <h2 id="questions-title" className="text-lg font-bold tracking-tight">
          {questions.length === 1 ? 'Check this date' : `Check these ${questions.length} dates`}
        </h2>
        <p className="mt-0.5 text-sm text-bark-500">
          From your emails. They go on the calendar only if you say so.
        </p>
      </header>
      <ul className="divide-y divide-birch-200">
        {questions.map((question) => (
          <Question
            key={question.id}
            question={asLocal(question)}
            onAnswer={(answer) => onAnswer(answer, question)}
            busy={busy}
            error={failedId === question.id ? error : ''}
          />
        ))}
      </ul>
    </section>
  )
}

interface QuestionProps {
  question: CalendarQuestion
  onAnswer: (answer: CalendarAnswer) => void
  busy: boolean
  error: string
}

function Question({ question, onAnswer, busy, error }: QuestionProps) {
  const { id, current, cancels, doubt, local_time: localTime } = question
  const [changing, setChanging] = useState(false)
  const changeRef = useRef<HTMLButtonElement>(null)
  const about = (
    <span className="sr-only">
      : {titleOf(question)}, {question.company}
    </span>
  )

  // As it is: only a time without a zone has to be sent, as the moment it is here.
  const confirm = () =>
    onAnswer({
      id,
      action: 'confirm',
      body:
        localTime && question.starts_at ? { day: question.day, starts_at: question.starts_at } : {},
    })

  return (
    <li className="px-4 py-5 sm:px-6 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-x-8">
      <div className="min-w-0">
        <h3 className="font-sans leading-snug font-semibold break-words">{titleOf(question)}</h3>
        <p className="text-sm text-bark-500">
          <Link
            to={`/applications/${question.application_id}`}
            className="underline-offset-2 hover:text-bark hover:underline"
          >
            {question.company}, {question.position}
          </Link>
        </p>

        <p className="mt-2 font-display text-xl font-bold tracking-tight tabular-nums">
          {cancels ? 'Called off' : dayLabel(question)}
          {!cancels && <span className="ml-2 font-sans text-base">{timeLabel(question)}</span>}
        </p>
        {current && (
          <p className="mt-0.5 text-sm text-bark-700">
            On your calendar now: <span className="tabular-nums">{dateLabel(current)}</span>
          </p>
        )}
      </div>
      <div className="mt-3 min-w-0 lg:mt-0">
        <p className="max-w-prose text-sm text-bark-700">
          {REASONS[doubt]}
          {localTime && doubt !== 'NO_TIME_ZONE' && ` ${REASONS.NO_TIME_ZONE}`}
        </p>
        <p className="mt-1 max-w-prose text-sm break-words text-bark-500">
          {question.quote && <q className="block">{question.quote}</q>}
          <span className="block">From {question.sender}</span>
        </p>

        {changing ? (
          <ChangeForm
            question={question}
            busy={busy}
            onSave={(body) => onAnswer({ id, action: 'confirm', body })}
            onCancel={() => {
              setChanging(false)
              requestAnimationFrame(() => changeRef.current?.focus())
            }}
          />
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={confirm}
              aria-disabled={busy || undefined}
              className={`btn-primary ${waiting}`}
            >
              {cancels ? 'Remove from calendar' : current ? 'Move it' : 'Add to calendar'}
              {about}
            </button>
            {!cancels && (
              <button
                ref={changeRef}
                type="button"
                onClick={() => setChanging(true)}
                className="btn-soft"
              >
                Change{about}
              </button>
            )}
            <button
              type="button"
              onClick={() => onAnswer({ id, action: 'dismiss' })}
              aria-disabled={busy || undefined}
              className={`btn-ghost ${waiting}`}
            >
              {current ? 'Keep it as it is' : 'Not an event'}
              {about}
            </button>
          </div>
        )}
        <p role="alert" className="field-error empty:mt-0">
          {error}
        </p>
      </div>
    </li>
  )
}

interface ChangeFormProps {
  question: CalendarQuestion
  busy: boolean
  onSave: (body: { day: string; starts_at?: string }) => void
  onCancel: () => void
}

function ChangeForm({ question, busy, onSave, onCancel }: ChangeFormProps) {
  const moment = momentOf(question)
  const [day, setDay] = useState(toDay(moment))
  const [time, setTime] = useState(question.starts_at ? toTime(moment) : '')
  const timeId = `time-${question.id}`
  // The button that opened this is gone: start keyboards and screen readers here.
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => formRef.current?.focus(), [])

  const save = (event: FormEvent) => {
    event.preventDefault()
    onSave(time ? { day, starts_at: toMoment(day, time) } : { day })
  }

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-label={`Change the date of ${titleOf(question)}, ${question.company}`}
      onSubmit={save}
      className="mt-4 outline-none"
    >
      <div className="grid gap-4 sm:max-w-md sm:grid-cols-2">
        <DatePicker label="Day" value={day} onChange={setDay} required />
        <div>
          <label htmlFor={timeId} className="label">
            Time <span className="font-normal text-bark-500">(optional)</span>
          </label>
          <input
            id={timeId}
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            className="mt-1.5 field"
          />
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="submit"
          aria-disabled={busy || undefined}
          className={`btn-primary ${waiting}`}
        >
          Save this date
        </button>
        <button type="button" onClick={onCancel} className="btn-ghost">
          Cancel
        </button>
      </div>
    </form>
  )
}
