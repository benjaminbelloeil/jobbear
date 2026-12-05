import type { ReactNode } from 'react'

import ErrorPanel from './ErrorPanel'

export interface PageStateProps {
  /** True while the first load is in flight (TanStack Query: `isPending`). */
  isLoading?: boolean
  /** The request error, if any (TanStack Query: `error`). */
  error?: unknown
  /** Called by "Try again" (TanStack Query: `refetch`). */
  onRetry?: () => void
  /** True when the request worked but there is nothing to show. */
  isEmpty?: boolean
  /** What the page looks like while loading: one of the page skeletons. */
  skeleton: ReactNode
  /** What the page shows when there is no data: one of the page empty states. */
  empty: ReactNode
  /** Names the thing that failed in the error panel, e.g. "your applications". */
  what?: string
  children: ReactNode
}

/**
 * The three states every data page needs, in one place. Order matters: loading first, then
 * error, then empty, then the real content.
 *
 *   <PageState isLoading={q.isPending} error={q.error} onRetry={q.refetch}
 *              isEmpty={q.data?.length === 0} skeleton={<ApplicationsSkeleton />}
 *              empty={<ApplicationsEmpty />} what="your applications">
 *     …the page…
 *   </PageState>
 */
export default function PageState({
  isLoading = false,
  error,
  onRetry,
  isEmpty = false,
  skeleton,
  empty,
  what,
  children,
}: PageStateProps) {
  if (isLoading) {
    return (
      <div role="status" aria-busy="true">
        <span className="sr-only">Loading{what ? ` ${what}` : ''}…</span>
        {skeleton}
      </div>
    )
  }
  if (error) return <ErrorPanel error={error} onRetry={onRetry} what={what} />
  if (isEmpty) return <div className="view-in">{empty}</div>
  return <>{children}</>
}
