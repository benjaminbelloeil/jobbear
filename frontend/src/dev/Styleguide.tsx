import { type ReactNode, useState } from 'react'

import ApplicationRow from '../components/ApplicationRow'
import BearMark from '../components/BearMark'
import SourceFunnel from '../components/charts/SourceFunnel'
import StatusBreakdown from '../components/charts/StatusBreakdown'
import WeeklyVolumeChart from '../components/charts/WeeklyVolumeChart'
import DetailList from '../components/DetailList'
import EmailReviewCard from '../components/EmailReviewCard'
import EmptyState from '../components/EmptyState'
import Icon from '../components/Icon'
import MetricStrip from '../components/MetricStrip'
import PageHeader from '../components/PageHeader'
import Pagination from '../components/Pagination'
import Panel from '../components/Panel'
import Skeleton from '../components/Skeleton'
import SkyMark from '../components/SkyMark'
import {
  ApplicationNotFound,
  ApplicationsEmpty,
  ApplicationsNoMatch,
  CalendarEmpty,
  DashboardEmpty,
  InboxEmpty,
  ResumesEmpty,
} from '../components/states/empties'
import PageState from '../components/states/PageState'
import {
  ApplicationDetailSkeleton,
  ApplicationsSkeleton,
  CalendarSkeleton,
  DashboardSkeleton,
  InboxSkeleton,
  NewApplicationSkeleton,
  ProfileSkeleton,
  ResumesSkeleton,
  SettingsSkeleton,
} from '../components/states/skeletons'
import StatusBadge from '../components/StatusBadge'
import StatusFilterChips from '../components/StatusFilterChips'
import StatusTimeline from '../components/StatusTimeline'
import { SOURCE_LABELS } from '../components/statusStyles'
import { APPLICATION_STATUSES, type ApplicationStatus } from '../types'
import {
  sampleApplications,
  sampleEmails,
  sampleEvents,
  sampleFunnel,
  sampleMetrics,
  sampleStatusCounts,
  sampleWeekly,
} from '../sample/data'

const PAGES: { id: string; label: string; skeleton: ReactNode; empty: ReactNode; what: string }[] =
  [
    {
      id: 'dashboard',
      label: 'Dashboard',
      skeleton: <DashboardSkeleton />,
      empty: <DashboardEmpty />,
      what: 'your dashboard',
    },
    {
      id: 'applications',
      label: 'Applications',
      skeleton: <ApplicationsSkeleton />,
      empty: <ApplicationsEmpty />,
      what: 'your applications',
    },
    {
      id: 'detail',
      label: 'Application',
      skeleton: <ApplicationDetailSkeleton />,
      empty: <ApplicationNotFound />,
      what: 'this application',
    },
    {
      id: 'new',
      label: 'New application',
      skeleton: <NewApplicationSkeleton />,
      empty: <ApplicationsNoMatch />,
      what: 'the form',
    },
    {
      id: 'inbox',
      label: 'Inbox',
      skeleton: <InboxSkeleton />,
      empty: <InboxEmpty />,
      what: 'your inbox',
    },
    {
      id: 'calendar',
      label: 'Calendar',
      skeleton: <CalendarSkeleton />,
      empty: <CalendarEmpty />,
      what: 'your calendar',
    },
    {
      id: 'resumes',
      label: 'Resumes',
      skeleton: <ResumesSkeleton />,
      empty: <ResumesEmpty />,
      what: 'your resumes',
    },
    // Profile and Settings are forms: with no saved data they show their defaults, so their
    // "empty" is the form itself and only loading and error differ.
    {
      id: 'profile',
      label: 'Profile',
      skeleton: <ProfileSkeleton />,
      empty: <ApplicationsNoMatch />,
      what: 'your profile',
    },
    {
      id: 'settings',
      label: 'Settings',
      skeleton: <SettingsSkeleton />,
      empty: <ApplicationsNoMatch />,
      what: 'your settings',
    },
  ]
const STATES = ['loading', 'error', 'empty'] as const

/** Dev-only preview of 6.6: every page's loading, error and empty state. */
function PageStatesPreview() {
  const [pageId, setPageId] = useState(PAGES[0]!.id)
  const [state, setState] = useState<(typeof STATES)[number]>('loading')
  const page = PAGES.find((p) => p.id === pageId) ?? PAGES[0]!
  const formPage = pageId === 'profile' || pageId === 'settings' || pageId === 'new'

  return (
    <Panel
      title="Page states"
      icon="activity"
      description="What each page shows while loading, when a request fails, and with no data."
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Page">
        {PAGES.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === pageId}
            onClick={() => setPageId(p.id)}
            className={p.id === pageId ? 'btn-primary' : 'btn-soft'}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="State">
        {STATES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === state}
            disabled={formPage && s === 'empty'}
            onClick={() => setState(s)}
            className={s === state ? 'btn-honey' : 'btn-ghost'}
          >
            {s[0]!.toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>
      <div className="mt-6 rounded-panel border border-dashed border-birch-300 bg-birch p-4 sm:p-6">
        <PageState
          key={`${pageId}-${state}`}
          isLoading={state === 'loading'}
          error={state === 'error' ? new Error('GET /applications → 502 Bad Gateway') : null}
          onRetry={() => setState('loading')}
          isEmpty={state === 'empty' && !formPage}
          skeleton={page.skeleton}
          empty={page.empty}
          what={page.what}
        >
          <p className="text-sm text-bark-500">The page’s real content renders here.</p>
        </PageState>
      </div>
    </Panel>
  )
}

/** Dev-only page: every presentational component rendered with fake data. */
export default function Styleguide() {
  // Local demo state only, so the chips can be clicked here.
  const [selected, setSelected] = useState<ApplicationStatus[]>(['INTERVIEWING'])
  const [page, setPage] = useState(1)
  const sample = sampleApplications[0]!

  return (
    <>
      <PageHeader
        title="Styleguide"
        description="Every JobBear component with sample data. Only available in development."
      />

      <div className="space-y-6">
        <PageStatesPreview />

        <MetricStrip metrics={sampleMetrics} />

        <div className="grid gap-6 lg:grid-cols-3">
          <Panel title="Applications per week" className="lg:col-span-2">
            <WeeklyVolumeChart weeks={sampleWeekly.weeks} goal={sampleWeekly.goal} />
          </Panel>
          <Panel title="Where things stand">
            <StatusBreakdown items={sampleStatusCounts} />
          </Panel>
        </div>

        <Panel title="Response rate by source">
          <SourceFunnel rows={sampleFunnel} />
        </Panel>

        <Panel title="Filters and table">
          <StatusFilterChips
            selected={selected}
            onToggle={(status) =>
              setSelected((current) =>
                current.includes(status)
                  ? current.filter((s) => s !== status)
                  : [...current, status],
              )
            }
          />
          <div className="-mx-5 mt-5 overflow-x-auto border-t border-birch-200 sm:-mx-6">
            <table className="min-w-full text-sm">
              <tbody className="divide-y divide-birch-200">
                {sampleApplications.map((app) => (
                  <ApplicationRow key={app.id} application={app} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="-mx-5 -mb-5 sm:-mx-6 sm:-mb-6">
            <Pagination page={page} pageSize={25} total={112} onPageChange={setPage} />
          </div>
        </Panel>

        <Panel title="Inbox review" className="p-0 sm:p-0">
          <div className="divide-y divide-birch-200">
            {sampleEmails.map((email) => (
              <EmailReviewCard
                key={email.id}
                email={email}
                actions={
                  <>
                    <button type="button" className="btn-primary">
                      <Icon name="link" size={16} />
                      Link to application
                    </button>
                    <button type="button" className="btn-ghost">
                      Dismiss
                    </button>
                  </>
                }
              />
            ))}
          </div>
        </Panel>

        <Panel title="Details">
          <DetailList
            items={[
              { label: 'Company', value: sample.company?.name },
              { label: 'Source', value: SOURCE_LABELS[sample.source] },
              { label: 'Location', value: sample.location },
              { label: 'Applied on', value: 'Sep 12, 2026' },
            ]}
          />
        </Panel>

        <Panel title="Greeting sky">
          <div className="flex flex-wrap items-end gap-8">
            {(['sunrise', 'day', 'sunset', 'night'] as const).map((phase) => (
              <figure key={phase} className="text-center">
                <SkyMark phase={phase} size={56} />
                <figcaption className="mt-2 text-xs text-bark-500">{phase}</figcaption>
              </figure>
            ))}
          </div>
        </Panel>

        <div className="grid gap-6 lg:grid-cols-3">
          <Panel title="Status history">
            <StatusTimeline events={sampleEvents} />
          </Panel>
          <Panel title="Badges and buttons" className="lg:col-span-2">
            <div className="flex flex-wrap gap-2">
              {APPLICATION_STATUSES.map((status) => (
                <StatusBadge key={status} status={status} />
              ))}
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" className="btn-honey">
                New application
              </button>
              <button type="button" className="btn-primary">
                Save changes
              </button>
              <button type="button" className="btn-ghost">
                Cancel
              </button>
            </div>
            <div className="mt-5 flex items-center gap-4">
              <BearMark size={48} />
              <BearMark size={48} mood="asleep" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          </Panel>
        </div>

        <EmptyState
          title="No applications yet"
          action={
            <button type="button" className="btn-primary">
              Add your first application
            </button>
          }
        >
          Add one here, or import your Notion export with the CLI script.
        </EmptyState>
      </div>
    </>
  )
}
