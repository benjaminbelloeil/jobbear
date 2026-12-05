import type { CSSProperties } from 'react'

interface SkeletonProps {
  className?: string
  style?: CSSProperties
}

/** Loading placeholder block with a travelling sheen. Size it with className (h-*, w-*). */
export default function Skeleton({ className = '', style }: SkeletonProps) {
  return (
    <div
      aria-hidden
      className={`skeleton-sheen rounded-control bg-birch-200 ${className}`}
      style={style}
    />
  )
}
