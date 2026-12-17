import { type ComponentType, lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'

import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Tabs, { TabPanel, type TabItem } from '../components/Tabs'
import { SettingsTabSkeleton } from '../components/states/skeletons'
import { isDemo } from '../mode'

// Each tab is its own chunk, loaded when it's first opened.
const AiSettings = lazy(() => import('./settings/AiSettings'))
const BillingSettings = lazy(() => import('./settings/BillingSettings'))
const EmailSettings = lazy(() => import('./settings/EmailSettings'))
const GoalSettings = lazy(() => import('./settings/GoalSettings'))
const PrivacySettings = lazy(() => import('./settings/PrivacySettings'))
const StatusSettings = lazy(() => import('./settings/StatusSettings'))
const ImportSettings = lazy(() => import('./settings/ImportSettings'))
const TrackingSettings = lazy(() => import('./settings/TrackingSettings'))
const ForwardingSetup = lazy(() => import('../components/ForwardingSetup'))

// One section at a time instead of one long page. The tab lives in the URL (?tab=goals) so
// the sidebar's "Edit goals" link lands on the right one. Each tab is its own file in
// pages/settings/.
const TABS = [
  { id: 'ai', label: 'AI model', icon: 'sparkle' },
  { id: 'email', label: 'Email', icon: 'mail' },
  { id: 'goals', label: 'Goals', icon: 'target' },
  { id: 'tracking', label: 'Tracking', icon: 'activity' },
  { id: 'privacy', label: 'Privacy', icon: 'shield' },
  { id: 'import', label: 'Import', icon: 'upload' },
  { id: 'status', label: 'Status', icon: 'check' },
  { id: 'billing', label: 'Billing', icon: 'key' },
] as const satisfies readonly TabItem<string>[]
type TabId = (typeof TABS)[number]['id']
// Tabs backed by real endpoints. They skip the read-only wrapper, which would disable
// their buttons ("Check again", "Test AI", the file picker) along with the not-yet-saveable fields.
const LIVE_TABS: ReadonlySet<TabId> = new Set(['import', 'status', 'billing'])
// Live parts of an otherwise read-only tab, shown above it and kept clickable: the
// forwarding address is a real endpoint even though the Gmail options aren't yet.
const LIVE_TOP: Partial<Record<TabId, ComponentType>> = { email: ForwardingSetup }
const isTab = (value: string | null): value is TabId => TABS.some((tab) => tab.id === value)

const VIEWS: Record<TabId, ComponentType> = {
  ai: AiSettings,
  email: EmailSettings,
  goals: GoalSettings,
  tracking: TrackingSettings,
  privacy: PrivacySettings,
  import: ImportSettings,
  status: StatusSettings,
  billing: BillingSettings,
}

export default function Settings() {
  // The API has no settings endpoints yet: the weekly goal, ghosting days, sync interval and
  // keys are read from .env when the backend starts. So a real build shows the tabs read-only
  // (a disabled <fieldset> disables every control inside it) instead of buttons that would
  // pretend to save. The demo keeps them clickable as a preview. Wire them once the endpoints
  // proposed in docs/replica/open-source-byok.md exist (keys are encrypted server-side and
  // never returned to the browser, only `last_four`).
  const readOnly = !isDemo()
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab: TabId = isTab(requested) ? requested : 'ai'
  const setTab = (id: TabId) => setParams({ tab: id }, { replace: true })
  const View = VIEWS[tab]
  const LiveTop = LIVE_TOP[tab]

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your AI, your inbox, and how JobBear keeps score."
      />

      {readOnly && !LIVE_TABS.has(tab) && (
        <p className="mb-6 flex max-w-3xl items-start gap-3 rounded-control bg-honey-50 px-4 py-3 text-sm text-bark-700 ring-1 ring-honey/40 ring-inset">
          <Icon name="clock" size={18} className="mt-0.5 shrink-0 text-honey-800" />
          <span>
            <span className="font-semibold text-bark">Editing settings here is coming soon.</span>{' '}
            For now your JobBear reads them from its <code className="font-mono">.env</code> file
            (for example <code className="font-mono">WEEKLY_GOAL</code> and{' '}
            <code className="font-mono">GHOSTED_AFTER_DAYS</code>); change them there and restart
            the backend.
          </span>
        </p>
      )}

      <Tabs tabs={TABS} value={tab} onChange={setTab} label="Settings sections" />

      <TabPanel key={tab} id={tab} className="mt-6">
        <Suspense fallback={<SettingsTabSkeleton tab={tab} />}>
          {LIVE_TABS.has(tab) ? (
            <View />
          ) : (
            <>
              {LiveTop && (
                <div className="mb-6">
                  <LiveTop />
                </div>
              )}
              <fieldset disabled={readOnly} className={readOnly ? 'opacity-70' : undefined}>
                <legend className="sr-only">
                  {readOnly ? 'Read-only until settings can be saved' : 'Settings'}
                </legend>
                <View />
              </fieldset>
            </>
          )}
        </Suspense>
      </TabPanel>
    </>
  )
}
