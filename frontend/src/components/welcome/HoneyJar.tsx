import { useId } from 'react'

/** Where the honey's surface sits in the artboard when the jar is empty and when it's full. */
const EMPTY = 78
const FULL = 0

/**
 * Setup progress as a honey jar: it fills one share per finished step. Decoration only, so
 * it's hidden from screen readers; "2 of 3 steps done" beside it says the same in words.
 */
export default function HoneyJar({
  done,
  total,
  width = 84,
  className = '',
}: {
  done: number
  total: number
  width?: number
  className?: string
}) {
  const clip = useId()
  const share = total > 0 ? Math.min(done / total, 1) : 0
  const drop = EMPTY + (FULL - EMPTY) * share
  return (
    <svg
      viewBox="0 0 100 116"
      width={width}
      height={width * 1.16}
      aria-hidden
      className={className}
      data-fill={share}
    >
      <defs>
        <clipPath id={clip}>
          <path d="M18 26h64q10 8 10 22v44q0 16-16 16H24q-16 0-16-16V48q0-14 10-22Z" />
        </clipPath>
      </defs>
      {/* Glass, then the honey behind it, then the outline over both. */}
      <g clipPath={`url(#${clip})`}>
        <rect width="100" height="116" className="fill-birch/10" />
        <g
          className="transition-transform duration-1000 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
          style={{ transform: `translateY(${drop}px)` }}
        >
          <path d="M0 38q12-7 25 0t25 0 25 0 25 0v90H0Z" className="fill-honey" />
          <path d="M0 46q12-7 25 0t25 0 25 0 25 0v90H0Z" className="fill-honey-600/35" />
        </g>
        <path
          d="M20 48v34"
          className="stroke-birch-50/50"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />
      </g>
      <path
        d="M18 26h64q10 8 10 22v44q0 16-16 16H24q-16 0-16-16V48q0-14 10-22Z"
        className="stroke-birch-50"
        strokeWidth="4"
        strokeLinejoin="round"
        fill="none"
      />
      <rect x="12" y="8" width="76" height="18" rx="6" className="fill-birch-50" />
      <path d="M22 17h56" className="stroke-birch-300" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}
