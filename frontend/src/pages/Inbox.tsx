import { type CSSProperties, useRef } from 'react'

import EmailOff from '../components/billing/EmailOff'
import EmailReviewCard from '../components/EmailReviewCard'
import Icon from '../components/Icon'
import MissingEmail from '../components/inbox/MissingEmail'
import ReviewActions from '../components/inbox/ReviewActions'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import { InboxEmpty } from '../components/states/empties'
import PageState from '../components/states/PageState'
import { InboxSkeleton } from '../components/states/skeletons'
import { useApplications } from '../hooks/useApplications'
import { useBilling } from '../hooks/useBilling'
import { useSyncEmails } from '../hooks/useMutations'
import { useRefreshWhenSorted, useReviewQueue } from '../hooks/useReviewQueue'
import { errorMessage, hasStatus } from '../lib/apiErrors'
import { emailIsOff } from '../lib/passes'
import type { EmailSyncResult } from '../types'

/** Nothing new, nothing waiting and nothing failed: the only case where an email may be missing. */
const foundNothing = (result: EmailSyncResult) =>
  !result.processed && !result.errors && !result.over_limit && !result.fetch_error

/** One sentence about what a sync did. */
function describeSync(result: EmailSyncResult): string {
  const waiting = result.over_limit ?? 0
  const limit = waiting
    ? ` ${waiting} ${waiting === 1 ? 'email is' : 'emails are'} over today’s limit. JobBear will sort ${waiting === 1 ? 'it' : 'them'} later, or you can do it below.`
    : ''
  // Gmail failing (e.g. an expired login) doesn't stop the sync of emails already stored.
  const fetch = result.fetch_error ? ` New mail couldn’t be fetched: ${result.fetch_error}` : ''
  if (result.processed === 0 && result.errors === 0) {
    return limit || fetch ? `Synced.${limit}${fetch}` : 'Synced. No new email has reached JobBear.'
  }
  const parts = [
    `${result.processed} new ${result.processed === 1 ? 'email' : 'emails'}`,
    `${result.matched} matched`,
    ...(result.created
      ? [`${result.created} ${result.created === 1 ? 'application' : 'applications'} added`]
      : []),
    `${result.auto_updated} updated on their own`,
    `${result.needs_review} for you to check`,
  ]
  if (result.errors) parts.push(`${result.errors} failed and will be retried`)
  const end = result.stopped_early ? ' The sync stopped early; try again later.' : ''
  return `Synced: ${parts.join(', ')}.${end}${limit}${fetch}`
}

export default function Inbox() {
  const queue = useReviewQueue()
  const billing = useBilling().data
  const locked = emailIsOff(billing)
  const emails = queue.data ?? []
  useRefreshWhenSorted(queue.data)
  const sync = useSyncEmails()
  // For the "which application" picker on each card.
  const applications = useApplications({ sort: '-last_activity_at', page_size: 100 })
  // When a card is handled it disappears; focus moves to the count above the list instead of
  // falling back to the top of the page.
  const countRef = useRef<HTMLParagraphElement>(null)
  const focusCount = () => countRef.current?.focus()

  // 409 is not a failure: another sync is running. It may be another account's, so don't
  // promise that it will bring this user's emails.
  const syncRunning = hasStatus(sync.error, 409)
  const syncNote = sync.isSuccess
    ? describeSync(sync.data)
    : syncRunning
      ? 'JobBear is busy with another sync. Try again in a minute.'
      : ''
  const syncError =
    sync.isError && !syncRunning ? errorMessage(sync.error, 'The sync didn’t run. Try again.') : ''

  const syncButton = (
    <button
      type="button"
      onClick={() => {
        if (!sync.isPending) sync.mutate()
      }}
      aria-disabled={sync.isPending || undefined}
      aria-busy={sync.isPending || undefined}
      className="btn-primary aria-disabled:cursor-wait"
    >
      <Icon
        name="refresh"
        size={16}
        className={sync.isPending ? 'animate-spin motion-reduce:animate-none' : ''}
      />
      {sync.isPending ? 'Syncing…' : 'Sync now'}
    </button>
  )

  return (
    <>
      {/* While the queue loads, the skeleton draws the header too; after that the header
          (and "Sync now") stays up whatever the queue holds, including inbox zero. */}
      {!queue.isPending && (
        <>
          <PageHeader
            title="Inbox"
            description="JobBear adds and updates applications from your email by itself. The ones it isn’t sure about wait here for you."
            actions={locked ? undefined : syncButton}
          />
          {locked && billing && (
            <div className="mb-6">
              <EmailOff billing={billing} />
            </div>
          )}
          {/* The sync's outcome, announced politely; a real failure is an alert. */}
          <p role="status" className="mb-4 text-sm text-bark-700 empty:hidden">
            {syncNote}
          </p>
          <p role="alert" className="mb-4 text-sm font-medium text-berry empty:hidden">
            {syncError}
          </p>
          {sync.isSuccess && foundNothing(sync.data) && !locked && <MissingEmail />}
        </>
      )}

      <PageState
        isLoading={queue.isPending}
        error={queue.error}
        onRetry={() => void queue.refetch()}
        isEmpty={queue.isSuccess && emails.length === 0}
        skeleton={<InboxSkeleton />}
        empty={locked ? null : <InboxEmpty />}
        what="your inbox"
      >
        <p ref={countRef} tabIndex={-1} className="mb-4 text-sm text-bark-500 outline-none">
          {emails.length === 1 ? '1 email needs' : `${emails.length} emails need`} a decision.
        </p>

        <Panel className="p-0 sm:p-0">
          <div className="list-in divide-y divide-birch-200">
            {emails.map((email, index) => (
              <div key={email.id} style={{ '--i': index } as CSSProperties}>
                <EmailReviewCard
                  email={email}
                  actions={
                    <ReviewActions
                      email={email}
                      applications={applications.data?.items ?? []}
                      applicationsFailed={applications.isError}
                      onDone={focusCount}
                    />
                  }
                />
              </div>
            ))}
          </div>
        </Panel>
      </PageState>
    </>
  )
}
