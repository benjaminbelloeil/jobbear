import type { CSSProperties } from 'react'

import EmailReviewCard from '../components/EmailReviewCard'
import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Panel from '../components/Panel'
import { InboxEmpty } from '../components/states/empties'
import PageState from '../components/states/PageState'
import { InboxSkeleton } from '../components/states/skeletons'
import { useReviewQueue } from '../hooks/useReviewQueue'

export default function Inbox() {
  const queue = useReviewQueue()
  const emails = queue.data ?? []

  // TODO(6.8): "Sync now" → POST /emails/sync; "Apply" and "Dismiss" → POST /emails/{id}/…
  return (
    <PageState
      isLoading={queue.isPending}
      error={queue.error}
      onRetry={() => void queue.refetch()}
      isEmpty={queue.isSuccess && emails.length === 0}
      skeleton={<InboxSkeleton />}
      empty={<InboxEmpty />}
      what="your inbox"
    >
      <PageHeader
        title="Inbox"
        description="Recruiter emails JobBear couldn't match, or wasn't sure about. Nothing changes until you decide."
        actions={
          <button type="button" className="btn-primary">
            <Icon name="refresh" size={16} />
            Sync now
          </button>
        }
      />

      <p className="mb-4 text-sm text-bark-500">
        {emails.length === 1 ? '1 email needs' : `${emails.length} emails need`} a decision.
      </p>

      <Panel className="p-0 sm:p-0">
        <div className="list-in divide-y divide-birch-200">
          {emails.map((email, index) => (
            <div key={email.id} style={{ '--i': index } as CSSProperties}>
              <EmailReviewCard
                email={email}
                actions={
                  <>
                    <button type="button" className="btn-primary">
                      <Icon name="check" size={16} />
                      Apply to application
                    </button>
                    <button type="button" className="btn-ghost">
                      Dismiss
                    </button>
                  </>
                }
              />
            </div>
          ))}
        </div>
      </Panel>
    </PageState>
  )
}
