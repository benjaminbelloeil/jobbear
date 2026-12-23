import { Link } from 'react-router-dom'

import BearMark from '../BearMark'
import EmptyState from '../EmptyState'
import ResumeUploadButton from '../resume/ResumeUploadButton'
import Icon from '../Icon'

/**
 * What each page says when the request worked but there's nothing yet. Each one names
 * why it's empty and the one action that fills it.
 */

/**
 * Sits above the dashboard until the first application. The dashboard itself stays visible
 * at zero, so a new user sees what they are about to fill.
 */
export function DashboardStart() {
  return (
    <section
      aria-labelledby="start-title"
      className="flex flex-wrap items-center gap-x-8 gap-y-5 rounded-panel bg-bark p-6 text-birch-50 sm:p-8"
    >
      <div className="min-w-0 flex-1 basis-80">
        <h2
          id="start-title"
          className="font-display text-2xl font-bold tracking-tight text-balance"
        >
          Add the first job you applied to
        </h2>
        <p className="mt-1.5 max-w-prose text-birch-300">
          One is enough to start. Everything below fills in as you add more, and once you forward
          your job emails, JobBear adds new ones by itself.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Link to="/applications/new" className="btn-honey">
          <Icon name="plus" size={16} />
          Add an application
        </Link>
        <Link to="/settings?tab=email" className="btn-outline-light">
          <Icon name="mail" size={16} />
          Forward job emails
        </Link>
      </div>
    </section>
  )
}

export function ReportEmpty() {
  return (
    <EmptyState
      title="Your report starts with your first application"
      action={
        <Link to="/applications/new" className="btn-honey">
          <Icon name="plus" size={16} />
          Add an application
        </Link>
      }
    >
      Already keep a list in Notion? Import it in Settings and the report fills in at once.
    </EmptyState>
  )
}

export function ApplicationsEmpty() {
  return (
    <EmptyState
      title="No applications yet"
      action={
        <Link to="/applications/new" className="btn-honey">
          <Icon name="plus" size={16} />
          Add your first application
        </Link>
      }
    >
      Add one by hand, or bring your history over with the Notion import in the self-hosting guide.
    </EmptyState>
  )
}

/** Applications filtered down to nothing: the fix is the filter, not adding data. */
export function ApplicationsNoMatch({ onClear }: { onClear?: () => void }) {
  return (
    <EmptyState
      compact
      title="Nothing matches these filters"
      action={
        onClear && (
          <button type="button" onClick={onClear} className="btn-soft">
            <Icon name="x" size={16} />
            Clear filters
          </button>
        )
      }
    >
      Try fewer statuses, or a wider date range.
    </EmptyState>
  )
}

export function ApplicationNotFound() {
  return (
    <EmptyState
      title="This application isn’t here"
      action={
        <Link to="/applications" className="btn-primary">
          <Icon name="chevronLeft" size={16} />
          Back to applications
        </Link>
      }
    >
      It may have been deleted, or the link is from another JobBear.
    </EmptyState>
  )
}

export function InboxEmpty() {
  return (
    <EmptyState
      title="Inbox zero. The bear approves."
      action={
        <Link to="/settings?tab=email" className="btn-soft">
          <Icon name="mail" size={16} />
          Email settings
        </Link>
      }
    >
      Recruiter emails JobBear isn’t sure about land here for you to check. None are waiting.
    </EmptyState>
  )
}

/** Above the empty week: the calendar stays, this says what will fill it. */
export function CalendarEmpty() {
  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-control bg-birch px-4 py-3.5">
      <BearMark size={36} mood="asleep" />
      <div className="min-w-0 flex-1 basis-72">
        <p className="font-semibold">Nothing scheduled yet</p>
        <p className="mt-0.5 text-sm text-bark-700">
          When a job email names an interview or a deadline, JobBear puts it here. So do
          applications that are due a follow-up.
        </p>
      </div>
      <Link to="/settings?tab=email" className="btn-soft">
        <Icon name="mail" size={16} />
        Email settings
      </Link>
    </div>
  )
}

export function ResumesEmpty() {
  return (
    <EmptyState
      title="No resume versions yet"
      action={<ResumeUploadButton label="Upload a resume" className="btn-honey" />}
    >
      Upload each version you send, and JobBear compares which one gets more replies.
    </EmptyState>
  )
}
