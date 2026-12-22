import { type ComponentType, lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'

import PageHeader from '../components/PageHeader'
import Tabs, { TabPanel, type TabItem } from '../components/Tabs'
import { SettingsTabSkeleton } from '../components/states/skeletons'
import { useIsHosted } from '../hooks/useBilling'

// Each tab is its own chunk, loaded when it's first opened.
const BillingSettings = lazy(() => import('./settings/BillingSettings'))
const ForwardingSetup = lazy(() => import('../components/ForwardingSetup'))
const GoalSettings = lazy(() => import('./settings/GoalSettings'))
const ImportSettings = lazy(() => import('./settings/ImportSettings'))
const PrivacySettings = lazy(() => import('./settings/PrivacySettings'))
const StatusSettings = lazy(() => import('./settings/StatusSettings'))
const TrackingSettings = lazy(() => import('./settings/TrackingSettings'))

// One section at a time instead of one long page. The tab lives in the URL (?tab=goals) so
// the sidebar's "Edit goals" link lands on the right one. Every control on every tab saves:
// a setting without an endpoint doesn't get a control.
const TABS = [
  { id: 'email', label: 'Email', icon: 'mail' },
  { id: 'goals', label: 'Goals', icon: 'target' },
  { id: 'tracking', label: 'Tracking', icon: 'activity' },
  { id: 'privacy', label: 'Privacy', icon: 'shield' },
  { id: 'import', label: 'Import', icon: 'upload' },
  { id: 'status', label: 'Status', icon: 'check' },
  { id: 'billing', label: 'Billing', icon: 'key' },
] as const satisfies readonly TabItem<string>[]
type TabId = (typeof TABS)[number]['id']

const VIEWS: Record<TabId, ComponentType> = {
  email: ForwardingSetup,
  goals: GoalSettings,
  tracking: TrackingSettings,
  privacy: PrivacySettings,
  import: ImportSettings,
  status: StatusSettings,
  billing: BillingSettings,
}

export default function Settings() {
  const { isOperator } = useIsHosted()
  const [params, setParams] = useSearchParams()
  // Status is about the server (database, AI key, scheduler) and its fixes are commands to
  // run on it: useful to whoever runs it, noise to a customer.
  const tabs = TABS.filter((tab) => tab.id !== 'status' || isOperator)
  const tab = tabs.find(({ id }) => id === params.get('tab'))?.id ?? 'email'
  const setTab = (id: TabId) => setParams({ tab: id }, { replace: true })
  const View = VIEWS[tab]

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your email, your goals, and how JobBear keeps score."
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Settings sections" />
      <TabPanel key={tab} id={tab} className="mt-6">
        <Suspense fallback={<SettingsTabSkeleton tab={tab} />}>
          <View />
        </Suspense>
      </TabPanel>
    </>
  )
}
