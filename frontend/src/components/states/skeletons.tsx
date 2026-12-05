import type { ReactNode } from 'react'

import Skeleton from '../Skeleton'

/**
 * Loading shapes for each page. They mirror the real layout (same grid, same panel
 * heights) so nothing jumps when the data arrives.
 */

function HeaderSkeleton({ action = true }: { action?: boolean }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 lg:mb-8">
      <div className="space-y-3">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-4 w-80 max-w-[70vw]" />
      </div>
      {action && <Skeleton className="h-10 w-40" />}
    </div>
  )
}

function PanelSkeleton({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`panel p-5 sm:p-6 ${className}`}>
      <div className="mb-5 flex items-center gap-3">
        <Skeleton className="h-9 w-9 rounded-[0.7rem]" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-52 max-w-full" />
        </div>
      </div>
      {children}
    </div>
  )
}

function Rows({ count, tall = false }: { count: number; tall?: boolean }) {
  return (
    <div className="divide-y divide-birch-200">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`flex items-center gap-4 ${tall ? 'py-4' : 'py-3'}`}>
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4" style={{ width: `${70 - ((i * 13) % 35)}%` }} />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  )
}

function Fields({ count }: { count: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-11 w-full" />
        </div>
      ))}
    </div>
  )
}

export function DashboardSkeleton() {
  return (
    <>
      <HeaderSkeleton />
      <div className="grid grid-cols-2 gap-5 panel p-5 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-2.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-3 w-20" />
          </div>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <PanelSkeleton>
          <Rows count={4} />
        </PanelSkeleton>
        <PanelSkeleton>
          <div className="space-y-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        </PanelSkeleton>
      </div>
    </>
  )
}

export function ApplicationsSkeleton() {
  return (
    <>
      <HeaderSkeleton />
      <div className="mb-5 flex flex-wrap gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-24 rounded-full" />
        ))}
      </div>
      <div className="panel px-5 sm:px-6">
        <Rows count={7} />
      </div>
    </>
  )
}

export function ApplicationDetailSkeleton() {
  return (
    <>
      <div className="mb-6 flex items-center gap-4 lg:mb-8">
        <Skeleton className="h-14 w-14 rounded-panel" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Skeleton className="hidden h-10 w-36 sm:block" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <PanelSkeleton>
            <Fields count={4} />
          </PanelSkeleton>
          <PanelSkeleton>
            <Skeleton className="h-28 w-full" />
          </PanelSkeleton>
        </div>
        <PanelSkeleton>
          <div className="space-y-5">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="h-3 w-3 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        </PanelSkeleton>
      </div>
    </>
  )
}

export function InboxSkeleton() {
  return (
    <>
      <HeaderSkeleton action={false} />
      <div className="divide-y divide-birch-200 panel">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="space-y-3 p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-full" />
              <Skeleton className="h-4 w-48" />
              <Skeleton className="ml-auto h-6 w-24 rounded-full" />
            </div>
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <div className="flex gap-2 pt-1">
              <Skeleton className="h-9 w-40" />
              <Skeleton className="h-9 w-24" />
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

export function CalendarSkeleton() {
  return (
    <>
      <HeaderSkeleton />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="panel p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-9 w-24" />
          </div>
          <div className="grid grid-cols-7 gap-2">
            {Array.from({ length: 35 }, (_, i) => (
              <Skeleton key={i} className="aspect-square w-full" />
            ))}
          </div>
        </div>
        <PanelSkeleton>
          <Rows count={4} />
        </PanelSkeleton>
      </div>
    </>
  )
}

export function ResumesSkeleton() {
  return (
    <>
      <HeaderSkeleton />
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="space-y-4 panel p-5 sm:p-6">
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-5 w-2/3" />
            <div className="flex gap-3">
              <Skeleton className="h-12 flex-1" />
              <Skeleton className="h-12 flex-1" />
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

/** Profile and Settings: tabs on top, then panels of fields. */
export function FormPageSkeleton() {
  return (
    <>
      <HeaderSkeleton action={false} />
      <div className="mb-6 flex gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-28" />
        ))}
      </div>
      <div className="space-y-6">
        <PanelSkeleton>
          <Fields count={4} />
        </PanelSkeleton>
        <PanelSkeleton>
          <Fields count={2} />
        </PanelSkeleton>
      </div>
    </>
  )
}

export const ProfileSkeleton = FormPageSkeleton
export const SettingsSkeleton = FormPageSkeleton

/** One settings tab's panels, shown inside the page while that tab's code loads. */
export function SettingsTabSkeleton() {
  return (
    <div className="space-y-6">
      <PanelSkeleton>
        <Fields count={4} />
      </PanelSkeleton>
      <PanelSkeleton>
        <Fields count={2} />
      </PanelSkeleton>
    </div>
  )
}
