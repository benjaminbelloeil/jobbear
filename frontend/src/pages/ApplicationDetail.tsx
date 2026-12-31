import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import DeleteApplication from '../components/application/DeleteApplication'
import EditDetailsForm from '../components/application/EditDetailsForm'
import EmailCompanyPanel from '../components/application/EmailCompanyPanel'
import EmailsPanel from '../components/application/EmailsPanel'
import FinishNotice from '../components/application/FinishNotice'
import KeywordPanel from '../components/application/KeywordPanel'
import LinksPanel from '../components/application/LinksPanel'
import NextStepValue from '../components/application/NextStepValue'
import NotesPanel from '../components/application/NotesPanel'
import PostingPanel from '../components/application/PostingPanel'
import StatusChangePanel from '../components/application/StatusChangePanel'
import DetailList from '../components/DetailList'
import HistoryBand from '../components/HistoryBand'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import StatusBadge from '../components/StatusBadge'
import { NEXT_ACTION_LABELS, SOURCE_LABELS } from '../components/statusStyles'
import { ApiError } from '../api/client'
import { ApplicationNotFound } from '../components/states/empties'
import SentEmails from '../components/email/SentEmails'
import ErrorPanel from '../components/states/ErrorPanel'
import PageState from '../components/states/PageState'
import { ApplicationDetailSkeleton } from '../components/states/skeletons'
import {
  useApplication,
  useApplicationEmails,
  useApplicationEvents,
} from '../hooks/useApplications'
import { useSentEmails } from '../hooks/useMailbox'
import { useResumes } from '../hooks/useResumes'
import { currentEvent, NEEDS_YOU } from '../lib/statusRules'
import type { Application } from '../types'

const plainDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

const goToEmail = (id: number | null) =>
  requestAnimationFrame(() => {
    const row = document.getElementById(`email-${id}`)
    row?.scrollIntoView?.({ block: 'center' })
    row?.focus({ preventScroll: true })
  })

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
  // Changing the next step takes away the button that did it; focus goes to the new step.
  const nextStep = useRef<HTMLSpanElement>(null)
  const showNextStep = () => requestAnimationFrame(() => nextStep.current?.focus())
  // The history loads separately; the page shows as soon as the application is here.
  const events = useApplicationEvents(app.id)
  const emails = useApplicationEmails(app.id)
  const sent = useSentEmails(app.id)
  // A link to one email, such as "Read the reply" on the follow-ups page.
  const linked = Number(useSearchParams()[0].get('email')) || null
  const [openEmail, setOpenEmail] = useState(linked)
  const showEmail = (emailId: number) => {
    setOpenEmail(emailId)
    goToEmail(emailId)
  }
  const linkedIsHere = emails.data?.some(({ id }) => id === linked) ?? false
  useEffect(() => {
    if (linkedIsHere) goToEmail(linked)
  }, [linked, linkedIsHere])
  // The email that put the application where it is now, so "Prepare for OA" leads to the test.
  const askedBy = currentEvent(events.data ?? [])?.email_id
  const stepEmail =
    NEEDS_YOU.includes(app.next_action) && emails.data?.some(({ id }) => id === askedBy)
      ? askedBy
      : null
  // An undo changes where the application can go next, so the status form starts over.
  const [undos, setUndos] = useState(0)
  // And a new status makes the outcome of an earlier undo old news.
  const [changes, setChanges] = useState(0)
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

      {app.next_action === 'FINISH_APPLICATION' && (
        <FinishNotice key={`finish-${app.id}`} appId={app.id} onDone={showNextStep} />
      )}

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
                  {
                    label: 'Next step',
                    value: (
                      <NextStepValue
                        app={app}
                        ref={nextStep}
                        onChanged={showNextStep}
                        onOpenEmail={stepEmail ? () => showEmail(stepEmail) : undefined}
                      />
                    ),
                  },
                  { label: 'Applied on', value: plainDate.format(new Date(app.applied_at)) },
                  {
                    label: 'Last activity',
                    value: app.last_activity_at
                      ? localDate.format(new Date(app.last_activity_at))
                      : 'No reply yet',
                  },
                  ...(app.followed_up_at
                    ? [
                        {
                          label: 'You followed up',
                          value: localDate.format(new Date(app.followed_up_at)),
                        },
                      ]
                    : []),
                ]}
              />
            </Panel>
          )}

          <EmailCompanyPanel key={`write-${app.id}`} app={app} />

          {sent.data && sent.data.length > 0 && (
            <Panel title="Emails you sent" icon="send">
              <SentEmails emails={sent.data} onOpenReply={showEmail} removable />
            </Panel>
          )}

          <EmailsPanel
            emails={emails.data ?? []}
            failed={emails.isError}
            open={openEmail}
            onOpen={setOpenEmail}
          />

          <PostingPanel key={`posting-${app.id}`} app={app} />

          <NotesPanel key={app.id} app={app} />
        </div>

        <div className="flex flex-col gap-6 xl:col-span-4">
          <StatusChangePanel
            key={`${app.id}-${undos}`}
            app={app}
            onChanged={() => setChanges((count) => count + 1)}
          />

          <LinksPanel key={`links-${app.id}`} appId={app.id} />

          <KeywordPanel app={app} />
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
            emails={emails.data}
            onOpenEmail={showEmail}
            upNext={app.next_action === 'NONE' ? undefined : NEXT_ACTION_LABELS[app.next_action]}
            onUndone={() => setUndos((count) => count + 1)}
          />
        )}
      </div>

      <div className="mt-6">
        <DeleteApplication key={`delete-${app.id}`} app={app} />
      </div>
    </>
  )
}
