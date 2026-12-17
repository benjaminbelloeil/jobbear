import type { ReactNode } from 'react'
import { SkeletonTheme } from 'react-loading-skeleton'

import Skeleton from '../Skeleton'

/*
 * Loading shapes, one per page (and one per Settings tab). Each mirrors its page block for
 * block: the same grid, the same panel heights at desktop width (measured from the real
 * pages), the same dark cards, so nothing jumps when the content arrives. If a page's
 * layout changes, update its skeleton here.
 */

// ---------------------------------------------------------------------------- pieces

/** Page title, description and the buttons on the right. */
function Header({
  title = 'w-64',
  lines = 1,
  actions = [],
}: {
  title?: string
  lines?: 1 | 2
  actions?: string[]
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 lg:mb-8">
      <div>
        <Skeleton className={`h-10 ${title}`} />
        {lines === 2 ? (
          <div className="mt-1.5 space-y-2">
            <Skeleton className="h-5 w-[36rem] max-w-[70vw]" />
            <Skeleton className="h-5 w-80 max-w-[60vw]" />
          </div>
        ) : (
          <Skeleton className="mt-2.5 h-5 w-96 max-w-[70vw]" />
        )}
      </div>
      {actions.length > 0 && (
        <div className="flex gap-2">
          {actions.map((w, i) => (
            <Skeleton key={i} className={`h-9 ${w}`} />
          ))}
        </div>
      )}
    </div>
  )
}

/** "← All applications" above a detail page's title. */
function BackLink() {
  return <Skeleton className="mt-3 mb-3 h-5 w-28" />
}

/** A row of page tabs (Dashboard, Profile, Settings). */
function TabRow({ widths, className = '' }: { widths: string[]; className?: string }) {
  return (
    <div className={`flex gap-1 ${className}`}>
      {widths.map((w, i) => (
        <Skeleton key={i} className={`h-11 ${w}`} />
      ))}
    </div>
  )
}

/** A light panel, sized like the real one. */
function Panel({ className = '', children }: { className?: string; children?: ReactNode }) {
  return <div className={`overflow-hidden panel p-5 sm:p-6 ${className}`}>{children}</div>
}

/** A dark (bark) card, with skeletons tinted to match it. */
function DarkPanel({ className = '', children }: { className?: string; children?: ReactNode }) {
  return (
    <div className={`overflow-hidden rounded-panel bg-bark p-6 sm:p-8 ${className}`}>
      <SkeletonTheme baseColor="#3A2C24" highlightColor="#4A3A30">
        {children}
      </SkeletonTheme>
    </div>
  )
}

/** Icon tile, title and description at the top of a panel. */
function PanelHead({ action = false }: { action?: boolean }) {
  return (
    <div className="mb-5 flex items-start gap-3">
      <Skeleton className="h-9 w-9 shrink-0 rounded-[0.7rem]" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-64 max-w-full" />
      </div>
      {action && <Skeleton className="h-4 w-24" />}
    </div>
  )
}

/** Labelled inputs, in one or two columns. */
function Fields({ count, cols = 1 }: { count: number; cols?: 1 | 2 }) {
  return (
    <div className={`grid gap-5 ${cols === 2 ? 'sm:grid-cols-2' : ''}`}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-11 w-full" />
        </div>
      ))}
    </div>
  )
}

/** Lines of body text. */
function Lines({ count, last = 'w-2/3' }: { count: number; last?: string }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className={`h-3.5 ${i === count - 1 ? last : 'w-full'}`} />
      ))}
    </div>
  )
}

/** A list row: tile, two lines of text, and something on the right. */
function ListRow({ end = 'w-20' }: { end?: string }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <Skeleton className="h-10 w-10 shrink-0 rounded-control" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-1/3" />
      </div>
      <Skeleton className={`h-6 ${end} rounded-full`} />
    </div>
  )
}

/** A label, a value and a bar, as in the "Going quiet" and goal lists. */
function BarRow() {
  return (
    <div className="space-y-2 py-1.5">
      <div className="flex justify-between gap-4">
        <Skeleton className="h-3.5 w-1/2" />
        <Skeleton className="h-3.5 w-16" />
      </div>
      <Skeleton className="h-2 w-full rounded-full" />
    </div>
  )
}

/** A setting with its switch on the right. */
function ToggleRow() {
  return (
    <div className="flex items-center gap-4 py-2">
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </div>
      <Skeleton className="h-6 w-11 rounded-full" />
    </div>
  )
}

// ---------------------------------------------------------------------------- pages

export function DashboardSkeleton() {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 lg:mb-8">
        <div className="flex items-center gap-4">
          <Skeleton className="h-16 w-16 rounded-full" />
          <div className="space-y-2.5">
            <Skeleton className="h-10 w-72" />
            <Skeleton className="h-7 w-96 max-w-[60vw] rounded-full" />
          </div>
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-40" />
          <Skeleton className="h-9 w-40" />
        </div>
      </div>
      <div className="grid grid-cols-2 overflow-hidden panel sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-2.5 p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </div>
      <TabRow widths={['w-18', 'w-22', 'w-28']} className="mt-8" />
      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <Panel className="xl:col-span-7 xl:h-[460px]">
          <PanelHead action />
          <Skeleton className="h-24 w-full rounded-panel" />
          <div className="mt-4 divide-y divide-birch-200">
            <ListRow end="w-24" />
            <ListRow end="w-24" />
            <ListRow end="w-24" />
          </div>
        </Panel>
        <Panel className="xl:col-span-5 xl:h-[460px]">
          <PanelHead />
          <div className="space-y-2">
            {Array.from({ length: 5 }, (_, i) => (
              <BarRow key={i} />
            ))}
          </div>
        </Panel>
      </div>
    </>
  )
}

export function ApplicationsSkeleton() {
  return (
    <>
      <Header title="w-60" actions={['w-44', 'w-40']} />
      <div className="mb-5 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          {['w-22', 'w-16', 'w-30', 'w-19', 'w-26', 'w-25', 'w-24', 'w-28'].map((w, i) => (
            <Skeleton key={i} className={`h-8.5 ${w} rounded-full`} />
          ))}
        </div>
        <Skeleton className="h-11 w-full sm:max-w-xs" />
      </div>
      <div className="overflow-hidden panel">
        <div className="flex gap-6 border-b border-birch-200 px-6 py-3.5">
          {['w-20', 'w-24', 'w-14', 'w-20', 'w-14', 'w-24'].map((w, i) => (
            <Skeleton key={i} className={`h-3 ${w} ${i > 2 ? 'hidden md:block' : ''}`} />
          ))}
        </div>
        <div className="divide-y divide-birch-200">
          {Array.from({ length: 12 }, (_, i) => (
            <div
              key={i}
              className="grid grid-cols-[8rem_1fr_7rem] items-center gap-6 px-6 py-3 md:grid-cols-[8rem_1.6fr_7rem_1fr_5rem_6rem]"
            >
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4" style={{ width: `${55 + ((i * 17) % 35)}%` }} />
              <Skeleton className="h-6 w-24 rounded-full" />
              <Skeleton className="hidden h-4 w-32 md:block" />
              <Skeleton className="hidden h-4 w-14 md:block" />
              <Skeleton className="hidden h-4 w-14 md:block" />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-birch-200 px-6 py-3.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-9 w-44" />
        </div>
      </div>
    </>
  )
}

export function ApplicationDetailSkeleton() {
  return (
    <>
      <BackLink />
      <Header title="w-[26rem] max-w-[70vw]" actions={['w-28 rounded-full', 'w-28']} />
      <div className="grid gap-6 xl:grid-cols-12">
        <div className="flex flex-col gap-6 xl:col-span-8">
          <Panel className="xl:h-[350px]">
            <PanelHead action />
            <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-36" />
                </div>
              ))}
            </div>
          </Panel>
          <Panel className="xl:h-[440px]">
            <PanelHead />
            <Lines count={3} />
            <div className="mt-5">
              <Lines count={6} last="w-1/2" />
            </div>
          </Panel>
          <Panel className="xl:h-[387px]">
            <PanelHead />
            <Lines count={8} />
          </Panel>
        </div>
        <div className="flex flex-col gap-6 xl:col-span-4">
          <Panel className="xl:h-[328px]">
            <PanelHead />
            <Fields count={2} />
            <Skeleton className="mt-5 h-10 w-full" />
          </Panel>
          <Panel className="xl:h-[320px]">
            <PanelHead />
            <div className="divide-y divide-birch-200">
              <ListRow end="w-4" />
              <ListRow end="w-4" />
              <ListRow end="w-4" />
            </div>
          </Panel>
          <Panel className="xl:h-[529px]">
            <PanelHead />
            <div className="flex flex-wrap gap-2">
              {['w-20', 'w-16', 'w-24', 'w-14', 'w-20', 'w-28', 'w-16', 'w-22'].map((w, i) => (
                <Skeleton key={i} className={`h-7 ${w} rounded-full`} />
              ))}
            </div>
            <div className="mt-6">
              <Lines count={5} />
            </div>
          </Panel>
        </div>
      </div>
      <DarkPanel className="mt-6 xl:h-[290px]">
        <Skeleton className="h-7 w-48" />
        <div className="mt-8 grid grid-cols-2 gap-7 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-4 w-4 rounded-full" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-20" />
            </div>
          ))}
        </div>
      </DarkPanel>
    </>
  )
}

export function NewApplicationSkeleton() {
  return (
    <>
      <BackLink />
      <Header title="w-80" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Panel className="lg:h-[476px]">
            <PanelHead />
            <Fields count={4} />
            <div className="mt-5 flex items-center justify-between gap-4">
              <Skeleton className="h-11 flex-1" />
              <Skeleton className="h-6 w-11 rounded-full" />
            </div>
          </Panel>
          <Panel className="lg:h-[335px]">
            <PanelHead />
            <Skeleton className="h-3.5 w-36" />
            <Skeleton className="mt-2 h-40 w-full" />
          </Panel>
          <Panel className="lg:h-[210px]">
            <PanelHead />
            <Skeleton className="h-24 w-full" />
          </Panel>
        </div>
        <div className="flex flex-col gap-6">
          <Panel className="lg:h-[382px]">
            <PanelHead />
            <Fields count={3} />
          </Panel>
          <DarkPanel className="lg:h-[475px]">
            <Skeleton className="h-14 w-14 rounded-full" />
            <Skeleton className="mt-4 h-5 w-40" />
            <div className="mt-6 space-y-6">
              {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-full" />
                  </div>
                </div>
              ))}
            </div>
          </DarkPanel>
        </div>
      </div>
    </>
  )
}

export function CalendarSkeleton() {
  return (
    <>
      <Header title="w-48" />
      <Panel className="lg:h-[392px]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Skeleton className="h-8 w-52" />
          <Skeleton className="h-9 w-48" />
        </div>
        <div className="mt-3 flex gap-4">
          {['w-20', 'w-24', 'w-20', 'w-20'].map((w, i) => (
            <Skeleton key={i} className={`h-3 ${w}`} />
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="space-y-3 rounded-control border border-birch-200 p-3 lg:h-64">
              <Skeleton className="h-3 w-8" />
              <Skeleton className="h-7 w-8" />
              {i % 3 !== 2 && <Skeleton className="h-20 w-full" />}
            </div>
          ))}
        </div>
      </Panel>
      <div className="mt-8">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="mt-2 h-4 w-64" />
        <div className="mt-4 space-y-6">
          <Panel className="lg:h-[192px]">
            <div className="flex justify-between">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-24" />
            </div>
            <div className="mt-2 divide-y divide-birch-200">
              <ListRow end="w-24" />
              <ListRow end="w-24" />
            </div>
          </Panel>
          <Panel className="lg:h-[121px]">
            <div className="flex justify-between">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-24" />
            </div>
            <ListRow end="w-24" />
          </Panel>
        </div>
      </div>
    </>
  )
}

export function ResumesSkeleton() {
  return (
    <>
      <Header title="w-52" actions={['w-40']} />
      <div className="mb-6 max-w-3xl space-y-3">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-2/3" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => {
          const body = (
            <>
              <Skeleton className="h-24 w-20" />
              <Skeleton className="mt-6 h-5 w-32" />
              <Skeleton className="mt-2 h-3 w-24" />
              <Skeleton className="mt-5 h-7 w-36" />
            </>
          )
          return i === 0 ? (
            <DarkPanel key={i} className="p-5 sm:p-5 xl:h-[258px]">
              {body}
            </DarkPanel>
          ) : (
            <Panel key={i} className="xl:h-[258px]">
              {body}
            </Panel>
          )
        })}
      </div>
      <div className="mt-6 overflow-hidden panel lg:h-[468px]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-birch-200 p-6">
          <div className="flex items-center gap-4">
            <Skeleton className="h-20 w-16" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-3.5 w-56" />
            </div>
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-20" />
            <Skeleton className="h-9 w-28" />
          </div>
        </div>
        <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="space-y-5 p-6">
            <Skeleton className="h-4 w-36" />
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="flex items-center gap-4">
                <Skeleton className="h-8 w-10" />
                <Skeleton className="h-2.5 flex-1 rounded-full" />
              </div>
            ))}
          </div>
          <div className="p-6">
            <Skeleton className="h-4 w-36" />
            <div className="mt-2 divide-y divide-birch-200">
              <ListRow end="w-24" />
              <ListRow end="w-24" />
              <ListRow end="w-24" />
            </div>
          </div>
        </div>
      </div>
      <Panel className="mt-6 lg:h-[365px]">
        <PanelHead />
        <div className="divide-y divide-birch-200">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex items-center justify-between gap-6 py-3.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      </Panel>
    </>
  )
}

export function InboxSkeleton() {
  return (
    <>
      <Header title="w-40" lines={2} actions={['w-32']} />
      <Skeleton className="mb-5 h-4 w-80 max-w-full" />
      <div className="divide-y divide-birch-200 overflow-hidden panel p-6">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="grid gap-6 py-5 md:grid-cols-[minmax(0,1fr)_15rem] lg:h-[190px]">
            <div className="space-y-3">
              <Skeleton className="h-3 w-72 max-w-full" />
              <Skeleton className="h-5 w-80 max-w-full" />
              <Lines count={2} last="w-3/4" />
              <div className="flex gap-2 pt-1">
                <Skeleton className="h-9 w-44" />
                <Skeleton className="h-9 w-20" />
              </div>
            </div>
            <div className="hidden space-y-2 rounded-control border border-birch-200 p-4 md:block">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-4 w-28" />
              <Skeleton className="mt-3 h-3 w-24" />
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export function ProfileSkeleton() {
  return (
    <>
      <Header title="w-40" />
      <DarkPanel className="lg:h-[257px]">
        <div className="flex items-center gap-5">
          <Skeleton className="h-20 w-20 shrink-0 rounded-full" />
          <div className="space-y-3">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-44" />
            <div className="flex gap-2">
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4 lg:pr-36">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-14" />
            </div>
          ))}
        </div>
      </DarkPanel>
      <TabRow widths={['w-34', 'w-28', 'w-30']} className="mt-8" />
      <div className="mt-6 grid gap-6 xl:grid-cols-12">
        <Panel className="xl:col-span-7 xl:h-[376px]">
          <PanelHead />
          <Skeleton className="h-3.5 w-24" />
          <div className="mt-2 flex flex-wrap gap-2">
            {['w-32', 'w-32', 'w-36'].map((w, i) => (
              <Skeleton key={i} className={`h-8 ${w} rounded-full`} />
            ))}
          </div>
          <Skeleton className="mt-3 h-11 w-full" />
          <Skeleton className="mt-6 h-3.5 w-24" />
          <div className="mt-2 flex gap-2">
            {['w-20', 'w-20', 'w-24'].map((w, i) => (
              <Skeleton key={i} className={`h-8 ${w} rounded-full`} />
            ))}
          </div>
        </Panel>
        <Panel className="xl:col-span-5 xl:h-[376px]">
          <PanelHead />
          <div className="space-y-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        </Panel>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------- settings

export type SettingsTab =
  'ai' | 'email' | 'goals' | 'tracking' | 'privacy' | 'import' | 'status' | 'billing'

/** One Settings tab's panels, matching that tab's layout. */
export function SettingsTabSkeleton({ tab = 'ai' }: { tab?: SettingsTab }) {
  switch (tab) {
    case 'billing':
      return (
        <Panel className="max-w-4xl">
          <PanelHead />
          <Skeleton className="h-12 w-full rounded-control" />
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-44 rounded-panel" />
            <Skeleton className="h-44 rounded-panel" />
          </div>
        </Panel>
      )
    case 'import':
      return (
        <Panel className="max-w-4xl">
          <PanelHead />
          <Skeleton className="h-11 w-56 rounded-control" />
          <Skeleton className="mt-3 h-3 w-2/3" />
        </Panel>
      )
    case 'status':
      return (
        <Panel className="max-w-4xl">
          <div className="flex items-center gap-3 border-b border-birch-200 pb-5">
            <Skeleton className="h-10 w-10 rounded-control" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-3 w-72" />
            </div>
          </div>
          {Array.from({ length: 7 }, (_, i) => (
            <ListRow key={i} end="w-0" />
          ))}
        </Panel>
      )
    case 'email':
      return (
        <div className="space-y-6">
          <DarkPanel className="lg:h-[200px]">
            <div className="flex items-center gap-3">
              <Skeleton className="h-11 w-11 rounded-control" />
              <div className="space-y-2">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3 w-48" />
              </div>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-6 w-16" />
                </div>
              ))}
            </div>
          </DarkPanel>
          <Panel className="lg:h-[222px]">
            <PanelHead />
            <div className="grid gap-3 sm:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))}
            </div>
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Panel key={i} className="lg:h-[453px]">
                <PanelHead />
                {Array.from({ length: 5 }, (_, j) => (
                  <ToggleRow key={j} />
                ))}
              </Panel>
            ))}
          </div>
        </div>
      )
    case 'goals':
      return (
        <div className="space-y-6">
          <Panel className="lg:h-[531px]">
            <PanelHead />
            <div className="space-y-4">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="flex items-center gap-4">
                  <Skeleton className="h-10 w-10 shrink-0 rounded-control" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-2 w-full rounded-full" />
                  </div>
                  <Skeleton className="h-9 w-24" />
                </div>
              ))}
            </div>
            <Skeleton className="mt-8 h-14 w-full" />
          </Panel>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Panel className="lg:h-[372px]">
              <PanelHead />
              <Fields count={2} cols={2} />
              <div className="mt-4">
                <ToggleRow />
                <ToggleRow />
              </div>
            </Panel>
            <Panel className="lg:h-[372px]">
              <PanelHead />
              <Lines count={6} />
            </Panel>
          </div>
        </div>
      )
    case 'tracking':
      return (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Panel key={i} className="lg:h-[408px]">
                <PanelHead />
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="mt-3 h-2 w-full rounded-full" />
                <div className="mt-6">
                  <ToggleRow />
                  <ToggleRow />
                  <ToggleRow />
                </div>
              </Panel>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Panel key={i} className="lg:h-[239px]">
                <PanelHead />
                <ToggleRow />
                <ToggleRow />
              </Panel>
            ))}
          </div>
        </div>
      )
    case 'privacy':
      return (
        <div className="space-y-6">
          <DarkPanel className="lg:h-[154px]">
            <Skeleton className="h-7 w-56" />
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          </DarkPanel>
          <div className="grid gap-6 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Panel key={i} className="lg:h-[482px]">
                <PanelHead />
                <div className="divide-y divide-birch-200">
                  {Array.from({ length: 5 }, (_, j) => (
                    <ListRow key={j} end="w-12" />
                  ))}
                </div>
              </Panel>
            ))}
          </div>
          <Panel className="lg:h-[376px]">
            <PanelHead />
            <div className="divide-y divide-birch-200">
              {Array.from({ length: 4 }, (_, j) => (
                <ListRow key={j} end="w-20" />
              ))}
            </div>
          </Panel>
        </div>
      )
    default:
      return (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <DarkPanel className="lg:h-[293px]">
              <div className="flex justify-between">
                <Skeleton className="h-12 w-12 rounded-control" />
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
              <Skeleton className="mt-6 h-6 w-32" />
              <Skeleton className="mt-2 h-3.5 w-24" />
              <Skeleton className="mt-3 h-3.5 w-40" />
              <div className="mt-6 flex gap-2">
                <Skeleton className="h-9 w-28" />
                <Skeleton className="h-9 w-20" />
              </div>
            </DarkPanel>
            <Panel className="lg:h-[293px]">
              <PanelHead />
              <Fields count={1} />
              <Skeleton className="mt-5 h-3.5 w-40" />
              <Skeleton className="mt-3 h-2 w-full rounded-full" />
            </Panel>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel className="lg:h-[409px]">
              <PanelHead />
              <div className="grid grid-cols-3 gap-4">
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="space-y-2">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-8 w-14" />
                  </div>
                ))}
              </div>
              <div className="mt-6 space-y-4">
                <BarRow />
                <BarRow />
              </div>
            </Panel>
            <Panel className="lg:h-[409px]">
              <PanelHead />
              {Array.from({ length: 4 }, (_, i) => (
                <ToggleRow key={i} />
              ))}
            </Panel>
          </div>
          <Panel className="lg:h-[395px]">
            <PanelHead />
            <div className="grid gap-3 sm:grid-cols-3">
              {Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="h-28 w-full" />
              ))}
            </div>
          </Panel>
        </div>
      )
  }
}

/** The Settings page: header, its tab row, then the open tab's panels. */
export function SettingsSkeleton({ tab = 'ai' }: { tab?: SettingsTab }) {
  return (
    <>
      <Header title="w-44" />
      <TabRow widths={['w-28', 'w-22', 'w-24', 'w-28', 'w-26']} />
      <div className="mt-6">
        <SettingsTabSkeleton tab={tab} />
      </div>
    </>
  )
}
