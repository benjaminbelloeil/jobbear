import type { CSSProperties, ReactNode } from 'react'
import LoadingSkeleton, { SkeletonTheme } from 'react-loading-skeleton'

import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'

/*
 * Loading placeholders, drawn by react-loading-skeleton (MIT): its shimmer is a single
 * GPU-friendly gradient sweep. Our wrapper owns size and corner radius through className
 * (h-*, w-*, rounded-*), so every page skeleton keeps its exact layout.
 */

interface SkeletonProps {
  className?: string
  style?: CSSProperties
}

export default function Skeleton({ className = '', style }: SkeletonProps) {
  return (
    <span
      aria-hidden
      className={`block overflow-hidden rounded-control ${className}`}
      style={style}
    >
      <LoadingSkeleton
        height="100%"
        borderRadius={0}
        containerClassName="block h-full leading-none"
      />
    </span>
  )
}

/** Bark colours, for skeletons on a dark card. */
export function DarkSkeletonColors({ children }: { children: ReactNode }) {
  const reduce = usePrefersReducedMotion()
  return (
    <SkeletonTheme
      baseColor="#3A2C24"
      highlightColor="#4A3A30"
      duration={1.4}
      enableAnimation={!reduce}
    >
      {children}
    </SkeletonTheme>
  )
}

/** Birch colours for every skeleton below it; the shimmer stops for reduced motion. */
export function SkeletonColors({ children }: { children: ReactNode }) {
  const reduce = usePrefersReducedMotion()
  return (
    <SkeletonTheme
      baseColor="#E4E5DD"
      highlightColor="#FAFAF7"
      duration={1.4}
      enableAnimation={!reduce}
    >
      {children}
    </SkeletonTheme>
  )
}
