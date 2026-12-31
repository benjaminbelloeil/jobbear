import { useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import BearCharacter from '../components/BearCharacter'
import SkyMark from '../components/SkyMark'
import SourceFunnel from '../components/charts/SourceFunnel'
import StatusBreakdown from '../components/charts/StatusBreakdown'
import WeeklyVolumeChart from '../components/charts/WeeklyVolumeChart'
import { skyPhase } from '../components/skyPhase'
import ComingUpList from '../components/ComingUpList'
import GoingQuietList from '../components/GoingQuietList'
import Icon from '../components/Icon'
import InsightList from '../components/InsightList'
import MetricStrip from '../components/MetricStrip'
import SentLetters from '../components/email/SentLetters'
import NeedsYouList from '../components/NeedsYouList'
import Panel from '../components/Panel'
import Tabs, { TabPanel } from '../components/Tabs'
import WeekJar from '../components/WeekJar'
import Skeleton, { DarkSkeletonColors } from '../components/Skeleton'
import { DashboardStart } from '../components/states/empties'
import ErrorPanel from '../components/states/ErrorPanel'
import PageState from '../components/states/PageState'
import { DashboardSkeleton } from '../components/states/skeletons'
import { useAccount } from '../hooks/useAccount'
import { useMailbox, useSentEmails } from '../hooks/useMailbox'
import { useComingUp, useGoingQuiet, useInsights, useNeedsYou } from '../hooks/useDashboard'
import { useReviewQueue } from '../hooks/useReviewQueue'
import { useSourceStats, useStatsSummary, useWeeklyStats } from '../hooks/useStats'
import {
  type ComingUpSpot,
  comingUpSpot,
  quietFromDay,
  toMetrics,
  toStatusCounts,
} from '../lib/dashboard'
import { firstNameOf } from '../lib/firstName'
import { groupSizes } from '../lib/needsYouGroups'

/** Arrival order for the dashboard's one entrance (see .dash-in in index.css). */
const order = (i: number) => ({ '--i': i }) as CSSProperties

const today = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})

// Three calm views instead of one wall of charts. The metric strip stays above all of them.
const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'progress', label: 'Progress' },
  { id: 'channels', label: 'What works' },
] as const
type TabId = (typeof TABS)[number]['id']

/** "YYYY-MM-DD" for the local day (toISOString would give the UTC day near midnight). */
const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function greeting(hour: number) {
  if (hour < 5) return 'Up late'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

/** What didn't load on a dark card, and a way to try again. */
function NightError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <p role="alert" className="text-sm text-birch-300">
      Your {what} didn’t load.{' '}
      <button
        type="button"
        onClick={onRetry}
        className="font-semibold text-honey underline-offset-4 hover:underline"
      >
        Try again
      </button>
    </p>
  )
}

/**
 * One panel's own loading and error states, so a slow or failed chart doesn't blank the whole
 * dashboard: the summary decides the page (PageState below), each panel handles the rest.
 */
function PanelData({
  query,
  what,
  height,
  night = false,
  children,
}: {
  query: { isPending: boolean; error: unknown; refetch: () => unknown }
  what: string
  height: string
  /** On a dark card: the light error panel and placeholder would be unreadable there. */
  night?: boolean
  children: ReactNode
}) {
  if (query.error) {
    return night ? (
      <NightError what={what} onRetry={() => void query.refetch()} />
    ) : (
      <ErrorPanel compact error={query.error} onRetry={() => void query.refetch()} what={what} />
    )
  }
  if (query.isPending) {
    return (
      <div role="status">
        <span className="sr-only">Loading {what}…</span>
        {night ? (
          <DarkSkeletonColors>
            <Skeleton className={`w-full ${height}`} />
          </DarkSkeletonColors>
        ) : (
          <Skeleton className={`w-full ${height}`} />
        )}
      </div>
    )
  }
  return <>{children}</>
}

/** Where "Coming up" sits on a wide screen. On a narrow one it is always the last card. */
const COMING_UP_PLACE: Record<ComingUpSpot['spot'], string> = {
  left: 'xl:col-span-7 xl:col-start-1 xl:row-start-2',
  right: 'xl:col-span-5 xl:col-start-8 xl:row-start-2',
  instead: 'xl:col-span-5 xl:col-start-8 xl:row-start-1',
  below: 'xl:col-span-12 xl:row-start-2',
}

export default function Dashboard() {
  const now = new Date()
  const [tab, setTab] = useState<TabId>('today')

  const summary = useStatsSummary()
  const weekly = useWeeklyStats()
  const sources = useSourceStats()
  // Same query (same key) as the sidebar badge and the Inbox page: one request for all three.
  const reviewQueue = useReviewQueue()
  const needsYou = useNeedsYou()
  const mailbox = useMailbox()
  const sent = useSentEmails().data ?? []
  const goingQuiet = useGoingQuiet()
  const upcoming = useComingUp()
  const hidden = needsYou.count - needsYou.items.length
  const account = useAccount()
  const firstName = account.data && firstNameOf(account.data)
  const insights = useInsights(summary.data, sources.data, weekly.data)

  const waiting = reviewQueue.data?.length ?? 0
  const total = summary.data?.total ?? 0
  const isNew = summary.isSuccess && total === 0

  // Wherever it leaves both columns about as tall, once all three have loaded.
  const placeComingUp = (): { spot: ComingUpSpot['spot'] | null; rows: number } => {
    if (isNew || needsYou.isPending || goingQuiet.isPending) return { spot: null, rows: 0 }
    // How many dates there are decides the place, so until then it waits under both columns.
    if (upcoming.isPending) return { spot: 'below', rows: 0 }
    return comingUpSpot(
      groupSizes(needsYou.items),
      // A card that failed to load stays, with its "Try again".
      goingQuiet.error ? 1 : goingQuiet.items.length,
      upcoming.items?.length ?? 0,
    )
  }
  const { spot, rows } = placeComingUp()
  const nothingQuiet =
    goingQuiet.daysQuiet.length === 0
      ? 'Nothing is waiting on a first reply.'
      : `Nothing has been quiet for long. An application shows up here after ${quietFromDay(goingQuiet.ghostAfterDays)} days without a reply.`
  const comingUpPanel = (
    <Panel
      title="Coming up"
      description="The next dates on your calendar."
      icon="calendar"
      className={`dash-in panel-hover ${spot ? COMING_UP_PLACE[spot] : ''}`}
      style={order(7)}
      actions={
        <Link
          to="/calendar"
          className="group inline-flex items-center gap-1 rounded-control text-sm font-medium text-bark-500 transition-colors hover:text-bark"
        >
          Calendar
          <Icon
            name="arrowRight"
            size={14}
            className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
          />
        </Link>
      }
    >
      <PanelData
        query={{ ...upcoming, error: upcoming.items ? null : upcoming.error }}
        what="your next dates"
        height="h-40"
      >
        {Boolean(upcoming.error) && (
          <p role="status" className="mb-3 text-sm text-bark-500">
            Couldn’t refresh your calendar, so these dates may be out of date.{' '}
            <button
              type="button"
              onClick={() => void upcoming.refetch()}
              className="rounded-control font-medium text-bark underline underline-offset-2"
            >
              Try again
            </button>
          </p>
        )}
        {upcoming.items && upcoming.items.length > 0 ? (
          <ComingUpList items={upcoming.items.slice(0, rows)} wide={spot === 'below'} />
        ) : (
          <p className="text-sm text-bark-500">
            Nothing after today. Interviews, deadlines and follow-ups show up here.
          </p>
        )}
      </PanelData>
    </Panel>
  )

  return (
    <PageState
      isLoading={summary.isPending}
      error={summary.error}
      onRetry={() => void summary.refetch()}
      skeleton={<DashboardSkeleton />}
      what="your dashboard"
    >
      <header className="dash-in mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 lg:mb-8">
        <div className="flex min-w-0 items-center gap-4">
          <BearCharacter mood="waving" size={64} className="hidden shrink-0 sm:block" />
          <div className="min-w-0">
            {/* The sky follows the clock: sunrise, sun, sunset, then the moon. */}
            <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight text-balance sm:text-4xl">
              <span className="min-w-0 wrap-break-word">
                {greeting(now.getHours())}
                {firstName && `, ${firstName}`}
              </span>
              <SkyMark phase={skyPhase(now.getHours())} size={40} className="-my-2" />
            </h1>
            {/* Two different kinds of line: the date is quiet metadata, the to-do count is
                an action that jumps to the "Needs you" panel. */}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="inline-flex items-center gap-1.5 text-sm text-bark-500">
                <Icon name="calendar" size={15} />
                <time dateTime={localDay(now)}>{today.format(now)}</time>
              </span>
              {needsYou.isSuccess && needsYou.count > 0 && (
                <a
                  href="#needs-you"
                  onClick={() => setTab('today')}
                  className="group inline-flex items-center gap-2 rounded-full bg-honey-50 py-1 pr-3 pl-2.5 text-sm font-semibold text-honey-800 ring-1 ring-honey/50 transition-colors duration-150 ring-inset hover:bg-honey/25"
                >
                  <span aria-hidden className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-honey opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-honey-600" />
                  </span>
                  {needsYou.count === 1 ? '1 thing needs you' : `${needsYou.count} things need you`}
                  <Icon
                    name="arrowRight"
                    size={14}
                    className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                  />
                </a>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/report" className="btn-soft">
            <Icon name="chart" size={16} />
            Search report
          </Link>
          <Link to="/inbox" className="btn-soft">
            <Icon name="inbox" size={16} />
            Review inbox
            {waiting > 0 && (
              <span className="rounded-full bg-honey px-1.5 text-xs font-semibold text-bark tabular-nums">
                {waiting}
                <span className="sr-only"> waiting</span>
              </span>
            )}
          </Link>
          <Link to="/applications/new" className="btn-primary hidden sm:inline-flex">
            <Icon name="plus" size={16} />
            New application
          </Link>
        </div>
      </header>

      {isNew && (
        <div className="dash-in mb-6" style={order(1)}>
          <DashboardStart />
        </div>
      )}

      <div className="dash-in" style={order(1)}>
        {summary.data && (
          <MetricStrip
            metrics={toMetrics(summary.data, weekly.data).map((metric) =>
              // Before the first application a 0% would read as a bad result.
              isNew ? { label: metric.label } : metric,
            )}
          />
        )}
      </div>

      <Tabs
        tabs={TABS}
        value={tab}
        onChange={setTab}
        label="Dashboard views"
        className="dash-in mt-8"
        style={order(2)}
      />

      <TabPanel
        key={tab}
        id={tab}
        className={`mt-6 grid items-stretch gap-6 xl:grid-cols-12 ${
          // The second row takes what is left, so both columns end at the same height.
          tab === 'today' && (spot === 'left' || spot === 'right') ? 'xl:grid-rows-[auto_1fr]' : ''
        }`}
      >
        {tab === 'today' && (
          <>
            <Panel
              id="needs-you"
              title="Needs you"
              description="Your own steps first, then follow-ups."
              icon="clock"
              className={`dash-in panel-hover xl:col-span-7 xl:col-start-1 xl:row-start-1 ${spot === 'right' ? 'xl:row-span-2' : ''}`}
              style={order(2)}
              actions={
                <Link
                  to={hidden > 0 ? '/applications?needs_you=1' : '/applications'}
                  className="group inline-flex items-center gap-1 rounded-control text-sm font-medium text-bark-500 transition-colors hover:text-bark"
                >
                  {hidden > 0 ? `See all ${needsYou.count}` : 'All applications'}
                  <Icon
                    name="arrowRight"
                    size={14}
                    className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                  />
                </Link>
              }
            >
              <PanelData query={needsYou} what="what needs you" height="h-56">
                {needsYou.items.length > 0 ? (
                  <NeedsYouList
                    items={needsYou.items}
                    canSend={Boolean(mailbox.data?.providers.length)}
                  />
                ) : (
                  <p className="py-6 text-sm text-bark-500">
                    {isNew
                      ? 'Interviews to prepare, assessments and follow-ups show up here, most urgent first.'
                      : 'Nothing waiting on you. Every open application is with the company.'}
                  </p>
                )}
              </PanelData>
            </Panel>

            {spot !== 'instead' && (
              <section
                aria-labelledby="going-quiet"
                className={`dash-in relative min-w-0 overflow-hidden rounded-panel bg-bark p-5 text-birch-50 sm:p-6 xl:col-span-5 xl:col-start-8 xl:row-start-1 ${spot === 'left' ? 'xl:row-span-2' : ''}`}
                style={order(6)}
              >
                <BearCharacter
                  mood="sleeping"
                  size={76}
                  outlined
                  className="pointer-events-none absolute top-3 right-3"
                />
                <div className="mb-5 pr-22">
                  <h2 id="going-quiet" className="text-lg font-bold tracking-tight">
                    Going quiet
                  </h2>
                  <p className="mt-0.5 text-sm text-birch-300">
                    No reply yet. JobBear marks an application ghosted after{' '}
                    {goingQuiet.ghostAfterDays} days.
                  </p>
                </div>
                <PanelData query={goingQuiet} what="quiet applications" height="h-56" night>
                  {goingQuiet.items.length > 0 ? (
                    <GoingQuietList
                      items={goingQuiet.items}
                      ghostAfterDays={goingQuiet.ghostAfterDays}
                      night
                    />
                  ) : (
                    <p className="py-6 text-sm text-birch-300">
                      {isNew
                        ? 'Applications without a reply show up here before they go cold.'
                        : nothingQuiet}
                    </p>
                  )}
                </PanelData>
              </section>
            )}
            {/* Always here, and moved with CSS only: under another parent React would build it
                again, and whoever is on its link with the keyboard would lose their place. */}
            {spot && comingUpPanel}
            {sent.length > 0 && (
              <Panel
                title="Emails you sent"
                description={`${sent.filter(({ reply }) => reply).length} of ${sent.length} answered.`}
                icon="send"
                className="dash-in panel-hover xl:col-span-12"
                style={order(8)}
                actions={
                  <Link
                    to="/follow-ups#sent"
                    className="group inline-flex items-center gap-1 rounded-control text-sm font-medium text-bark-500 transition-colors hover:text-bark"
                  >
                    See all
                    <Icon
                      name="arrowRight"
                      size={14}
                      className="transition-transform duration-200 ease-arrive group-hover:translate-x-0.5"
                    />
                  </Link>
                }
              >
                <SentLetters emails={sent.slice(0, 3)} />
              </Panel>
            )}
            {spot === 'instead' && (
              <p className="flex items-start gap-2 text-sm text-bark-500 xl:col-span-12">
                <Icon name="hourglass" size={16} className="mt-0.5 shrink-0" />
                {nothingQuiet}
              </p>
            )}
          </>
        )}
        {tab === 'progress' && (
          <>
            <Panel
              title="Applications per week"
              description={
                weekly.data
                  ? `Bars turn honey when you hit your goal of ${weekly.data.goal}.`
                  : 'Bars turn honey when you hit your weekly goal.'
              }
              icon="chart"
              className={`dash-in panel-hover ${weekly.error ? 'xl:col-span-12' : 'xl:col-span-8'}`}
              style={order(3)}
            >
              <PanelData query={weekly} what="weekly volume" height="h-[260px]">
                {weekly.data && (
                  <WeeklyVolumeChart
                    weeks={weekly.data.weeks}
                    goal={weekly.data.goal}
                    height={260}
                  />
                )}
              </PanelData>
            </Panel>

            {/* When the weeks don't load, the chart's own message is enough. */}
            {!weekly.error && (
              <section
                aria-label="This week"
                className="dash-in flex min-w-0 flex-col rounded-panel bg-bark p-5 text-birch-50 sm:p-6 xl:col-span-4"
                style={order(5)}
              >
                {weekly.data ? (
                  <WeekJar {...weekly.data} />
                ) : (
                  <p role="status" className="text-sm text-birch-300">
                    Counting this week…
                  </p>
                )}
              </section>
            )}

            <Panel
              title="Where things stand"
              description="Every application, by its current status."
              icon="pie"
              className="dash-in panel-hover xl:col-span-12"
              style={order(7)}
            >
              {isNew ? (
                <p className="py-6 text-sm text-bark-500">
                  Applied, interview, offer: each status gets its own bar here.
                </p>
              ) : (
                summary.data && <StatusBreakdown items={toStatusCounts(summary.data)} />
              )}
            </Panel>
          </>
        )}
        {tab === 'channels' && (
          <>
            <section
              className="dash-in relative min-w-0 overflow-hidden rounded-panel bg-bark p-6 text-birch-50 sm:p-7 xl:col-span-4"
              style={order(4)}
            >
              <BearCharacter
                mood="reading"
                size={76}
                outlined
                className="pointer-events-none absolute -top-1 -right-1"
              />
              <div className="relative">
                <h2 className="pr-16 text-lg font-bold tracking-tight">What’s working</h2>
                <p className="mt-0.5 mb-6 pr-16 text-sm text-birch-300">
                  {isNew
                    ? 'Patterns from your own search.'
                    : `From your ${total} ${total === 1 ? 'application' : 'applications'}.`}
                </p>
                {sources.error ? (
                  <NightError what="channel numbers" onRetry={() => void sources.refetch()} />
                ) : insights.length > 0 && !isNew ? (
                  <InsightList insights={insights} />
                ) : (
                  <p className="text-sm text-birch-300">
                    {sources.isPending
                      ? 'Reading your numbers…'
                      : isNew
                        ? 'Once you have sent a few applications, JobBear tells you which channel gets replies.'
                        : 'A few more applications and patterns start to show here.'}
                  </p>
                )}
              </div>
            </section>

            <Panel
              title="Response rate by source"
              description="Which channel gets answers. Put your time where the replies are."
              icon="funnel"
              className="dash-in panel-hover xl:col-span-8"
              style={order(5)}
            >
              <PanelData query={sources} what="your channels" height="h-56">
                {isNew ? (
                  <p className="py-6 text-sm text-bark-500">
                    Referrals, job boards, company sites: see here which one gets you replies.
                  </p>
                ) : (
                  sources.data && <SourceFunnel rows={sources.data} />
                )}
              </PanelData>
            </Panel>
          </>
        )}
      </TabPanel>
    </PageState>
  )
}
