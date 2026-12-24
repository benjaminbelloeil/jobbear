import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import EditDetailsForm from '../components/application/EditDetailsForm'
import NotesPanel from '../components/application/NotesPanel'
import PostingPanel from '../components/application/PostingPanel'
import StatusChangePanel from '../components/application/StatusChangePanel'
import DetailList from '../components/DetailList'
import EmailLinks from '../components/EmailLinks'
import EmptyState from '../components/EmptyState'
import HistoryBand from '../components/HistoryBand'
import Icon from '../components/Icon'
import KeywordMatch from '../components/KeywordMatch'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import StatusBadge from '../components/StatusBadge'
import { NEXT_ACTION_LABELS, SOURCE_LABELS } from '../components/statusStyles'
import { ApiError } from '../api/client'
import { ApplicationNotFound } from '../components/states/empties'
import ErrorPanel from '../components/states/ErrorPanel'
import PageState from '../components/states/PageState'
import { ApplicationDetailSkeleton } from '../components/states/skeletons'
import { useApplication, useApplicationEvents, useApplicationLinks } from '../hooks/useApplications'
import { useKeywordMatch } from '../hooks/useKeywordMatch'
import { useResumes } from '../hooks/useResumes'
import type { Application } from '../types'

const plainDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export default function ApplicationDetail() {
  const id = Number(useParams().id)
  const application = useApplication(id)
  // A bad id in the URL (/applications/abc) never reaches the API: it is simply not found.
  const validId = Number.isInteger(id) && id > 0
  const notFound =
    !validId || (application.error instanceof ApiError && application.error.status === 404)

  if (notFound) return <ApplicationNotFound />
  return (
    <PageState
      isLoading={application.isPending}
      error={application.error}
      onRetry={() => void application.refetch()}
      skeleton={<ApplicationDetailSkeleton />}
      empty={null}
      what="this application"
    >
      {application.data && <Detail app={application.data} />}
    </PageState>
  )
}

function Detail({ app }: { app: Application }) {
  const [editing, setEditing] = useState(false)
  // Save or Cancel brings the "Edit details" button back; focus returns to it.
  const editButton = useRef<HTMLButtonElement>(null)
  const closeEditor = () => {
    setEditing(false)
    requestAnimationFrame(() => editButton.current?.focus())
  }
  // The history loads separately; the page shows as soon as the application is here.
  const events = useApplicationEvents(app.id)
  // An undo changes where the application can go next, so the status form starts over.
  const [undos, setUndos] = useState(0)
  // And a new status makes the outcome of an earlier undo old news.
  const [changes, setChanges] = useState(0)
  const match = useKeywordMatch(app.id)
  const links = useApplicationLinks(app.id)
  const resumes = useResumes()
  const resume = resumes.data?.find((row) => row.id === app.resume_id)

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
          title={app.position}
          description={app.company?.name}
          actions={
            <div className="flex items-center gap-3">
              <StatusBadge status={app.status} className="px-3 py-1 text-sm" />
              {!editing && (
                <button
                  ref={editButton}
                  type="button"
                  onClick={() => setEditing(true)}
                  className="btn-soft"
                >
                  <Icon name="pencil" size={15} />
                  Edit details
                </button>
              )}
            </div>
          }
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-8">
          {editing ? (
            <EditDetailsForm app={app} onDone={closeEditor} />
          ) : (
            <Panel
              title="Details"
              actions={
                app.job_url && (
                  <a
                    href={app.job_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm text-bark-500 hover:text-bark"
                  >
                    Job posting
                    <Icon name="external" size={14} />
                  </a>
                )
              }
            >
              <DetailList
                items={[
                  { label: 'Company', value: app.company?.name },
                  { label: 'Source', value: SOURCE_LABELS[app.source] },
                  { label: 'Resume sent', value: resume?.name ?? 'Not recorded' },
                  {
                    label: 'Location',
                    value: [app.location, app.remote ? 'Remote' : null].filter(Boolean).join(', '),
                  },
                  { label: 'Next step', value: NEXT_ACTION_LABELS[app.next_action] },
                  { label: 'Applied on', value: plainDate.format(new Date(app.applied_at)) },
                  {
                    label: 'Last activity',
                    value: app.last_activity_at
                      ? localDate.format(new Date(app.last_activity_at))
                      : 'No reply yet',
                  },
                ]}
              />
            </Panel>
          )}

          <PostingPanel key={`posting-${app.id}`} app={app} />

          <NotesPanel key={app.id} app={app} />
        </div>

        <div className="flex flex-col gap-6 xl:col-span-4">
          <StatusChangePanel
            key={`${app.id}-${undos}`}
            app={app}
            onChanged={() => setChanges((count) => count + 1)}
          />

          <Panel
            title="Links from your emails"
            description="Assessments, booking pages and guides."
          >
            {links.isPending ? null : links.isError ? (
              <p className="text-sm text-bark-700">Couldn’t load the links. Reload to try again.</p>
            ) : links.data.length > 0 ? (
              <EmailLinks links={links.data} />
            ) : (
              <EmptyState compact title="No links yet">
                Links in recruiter emails, like an assessment or a booking page, appear here.
              </EmptyState>
            )}
          </Panel>

          <Panel
            title="Keyword match"
            description="How much of the posting your resume covers."
            className="flex-1"
          >
            {match ? (
              <KeywordMatch
                matched={match.matched}
                missing={match.missing}
                resumeName={resume?.name ?? 'your resume'}
              />
            ) : (
              <EmptyState compact title="Coming soon">
                JobBear will check the posting you saved against the resume you sent.
              </EmptyState>
            )}
          </Panel>
        </div>
      </div>

      <div className="mt-6">
        {events.error ? (
          <ErrorPanel
            compact
            error={events.error}
            onRetry={() => void events.refetch()}
            what="the history"
          />
        ) : (
          <HistoryBand
            key={`${app.id}-${changes}`}
            appId={app.id}
            events={events.data ?? []}
            upNext={app.next_action === 'NONE' ? undefined : NEXT_ACTION_LABELS[app.next_action]}
            onUndone={() => setUndos((count) => count + 1)}
          />
        )}
      </div>
    </>
  )
}
