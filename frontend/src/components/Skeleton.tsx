interface SkeletonProps {
  className?: string
}

/** Loading placeholder block with a travelling sheen. Size it with className (h-*, w-*). */
export default function Skeleton({ className = '' }: SkeletonProps) {
  return <div aria-hidden className={`skeleton-sheen rounded-control bg-birch-200 ${className}`} />
}
