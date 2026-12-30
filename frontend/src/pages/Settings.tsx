import { type ComponentType, lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import Icon from '../components/Icon'
import PageHeader from '../components/PageHeader'
import Tabs, { TabPanel, type TabItem } from '../components/Tabs'
import { SettingsTabSkeleton } from '../components/states/skeletons'
import { useIsHosted } from '../hooks/useBilling'
import { usePreferences, useUpdatePreferences } from '../hooks/usePreferences'
import {
  type Draftable,
  NameDraftContext,
  pendingChanges,
  SettingsDraftContext,
} from './settings/draft'

// Each tab is its own chunk, loaded when it's first opened.
const AccountSettings = lazy(() => import('./settings/AccountSettings'))
const BillingSettings = lazy(() => import('./settings/BillingSettings'))
const EmailSettings = lazy(() => import('./settings/EmailSettings'))
const GoalSettings = lazy(() => import('./settings/GoalSettings'))
const ImportSettings = lazy(() => import('./settings/ImportSettings'))
const PrivacySettings = lazy(() => import('./settings/PrivacySettings'))
const StatusSettings = lazy(() => import('./settings/StatusSettings'))
const TrackingSettings = lazy(() => import('./settings/TrackingSettings'))

// One section at a time instead of one long page. The tab lives in the URL (?tab=goals) so
// the sidebar's "Edit goals" link lands on the right one. Every control on every tab saves:
// a setting without an endpoint doesn't get a control.
const TABS = [
  { id: 'account', label: 'Account', icon: 'user' },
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
  account: AccountSettings,
  email: EmailSettings,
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
  const tab = tabs.find(({ id }) => id === params.get('tab'))?.id ?? 'account'
  const setTab = (id: TabId) => setParams({ tab: id }, { replace: true })
  const View = VIEWS[tab]

  const saved = usePreferences().data
  const update = useUpdatePreferences()
  const [draft, setDraft] = useState<Partial<Draftable>>({})
  const nameDraft = useState<string>()
  const [invalid, setInvalid] = useState(false)
  const changes = pendingChanges(draft, saved)
  const changed = Object.keys(changes).length > 0
  const context = useMemo(
    () => ({
      draft,
      change: (values: Partial<Draftable>) => setDraft((old) => ({ ...old, ...values })),
      setInvalid,
    }),
    [draft],
  )
  const save = () => {
    if (changed && !invalid && !update.isPending) update.mutate(changes)
  }

  // Closing or reloading the page would drop the edits: let the browser ask first.
  useEffect(() => {
    if (!changed) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  return (
    <SettingsDraftContext value={context}>
      <PageHeader
        title="Settings"
        description="Your account, your email, and how JobBear keeps score."
      />
      {/* Stays at the top while the tab scrolls (under the app bar on phones), so Save is
          always within reach. */}
      <div className="sticky top-14 z-20 -mx-4 bg-birch px-4 sm:-mx-8 sm:px-8 lg:top-0 lg:-mx-10 lg:px-10">
        <div className="flex items-center gap-3 border-b border-birch-300">
          {/* The fade says "more tabs this way" when the bar is wider than the screen. */}
          <div className="min-w-0 flex-1 self-end mask-r-from-[calc(100%-1.5rem)]">
            <Tabs
              tabs={tabs}
              value={tab}
              onChange={setTab}
              label="Settings sections"
              className="mx-0 px-0 pr-6 shadow-none!"
            />
          </div>
          <p role="status" className="shrink-0 text-sm text-bark-500 max-[1400px]:sr-only">
            {changed ? 'Unsaved changes' : update.isSuccess ? 'Saved' : ''}
          </p>
          <button
            type="button"
            aria-label="Save changes"
            aria-disabled={!changed || invalid || update.isPending}
            onClick={save}
            className="btn-honey my-1.5 shrink-0 aria-disabled:cursor-default aria-disabled:bg-birch-200 aria-disabled:text-bark-500 aria-disabled:shadow-none"
          >
            {update.isPending ? (
              <Icon name="loader" size={15} className="animate-spin motion-reduce:animate-none" />
            ) : (
              update.isSuccess && !changed && <Icon name="check" size={15} />
            )}
            <span className="sm:hidden">Save</span>
            <span className="max-sm:hidden">Save changes</span>
          </button>
        </div>
        {update.isError && changed && (
          <p role="alert" className="py-2.5 text-sm font-medium text-berry">
            Your changes weren’t saved. Try again in a moment.
          </p>
        )}
      </div>
      <TabPanel key={tab} id={tab} className="mt-6">
        <Suspense fallback={<SettingsTabSkeleton tab={tab} />}>
          <NameDraftContext value={nameDraft}>
            <View />
          </NameDraftContext>
        </Suspense>
      </TabPanel>
    </SettingsDraftContext>
  )
}
