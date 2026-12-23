import { Link } from 'react-router-dom'

import EmptyState from '../EmptyState'
import Icon from '../Icon'

/**
 * What each page says when the request worked but there's nothing yet. Each one names
 * why it's empty and the one action that fills it.
 */

export function DashboardEmpty() {
  return (
    <EmptyState
      title="Your dashboard wakes up with your first application"
      action={
        <Link to="/applications/new" className="btn-honey">
          <Icon name="plus" size={16} />
          Add an application
        </Link>
      }
    >
      Response rates, weekly volume and ghosting all build from what you track here.
    </EmptyState>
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

export function CalendarEmpty() {
  return (
    <EmptyState
      title="Nothing on the calendar"
      action={
        <Link to="/applications" className="btn-soft">
          <Icon name="applications" size={16} />
          Open applications
        </Link>
      }
    >
      Interviews, assessments and follow-ups show up here once an application has a date.
    </EmptyState>
  )
}

export function ResumesEmpty() {
  return (
    <EmptyState
      title="No resume versions yet"
      action={
        <button type="button" className="btn-honey">
          <Icon name="upload" size={16} />
          Upload a resume
        </button>
      }
    >
      Upload each version you send, and JobBear compares which one gets more replies.
    </EmptyState>
  )
}
