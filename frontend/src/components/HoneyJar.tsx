import { useId } from 'react'

import BearMark from './BearMark'

const TOP = 38
const BOTTOM = 146

/** A jar of honey, as full as the goal is met. Decorative: the numbers are beside it. */
export default function HoneyJar({
  share,
  className = '',
}: {
  /** 0–1. More than the goal is still one full jar. */
  share: number
  className?: string
}) {
  const inside = useId()
  const full = Math.min(1, Math.max(0, share))
  const level = BOTTOM - (BOTTOM - TOP) * full
  return (
    <svg viewBox="0 0 140 158" aria-hidden className={className}>
      <clipPath id={inside}>
        <rect x="19" y="34" width="102" height={BOTTOM - 34} rx="22" />
      </clipPath>
      <rect x="13" y="28" width="114" height="124" rx="27" className="fill-birch/10" />
      <g clipPath={`url(#${inside})`}>
        {full > 0 && (
          <g className="honey-rise">
            <path
              d={`M0 ${level}q17.5-6 35 0t35 0 35 0 35 0V${BOTTOM + 8}H0Z`}
              className="fill-honey"
            />
            <path
              d={`M0 ${level + 9}q17.5 6 35 0t35 0 35 0 35 0V${BOTTOM + 8}H0Z`}
              className="fill-honey-600/45"
            />
          </g>
        )}
      </g>
      <rect
        x="13"
        y="28"
        width="114"
        height="124"
        rx="27"
        fill="none"
        strokeWidth="3"
        className="stroke-birch/45"
      />
      <path
        d="M27 58v44"
        strokeWidth="5"
        strokeLinecap="round"
        fill="none"
        className="stroke-birch-50/45"
      />
      <rect x="22" y="6" width="96" height="24" rx="8" className="fill-honey-600" />
      <rect x="22" y="6" width="96" height="9" rx="4.5" className="fill-honey" />
      <rect x="41" y="72" width="58" height="52" rx="10" className="fill-birch-50" />
      <g transform="translate(51 79)">
        <BearMark size={38} mood={full > 0 ? 'awake' : 'asleep'} />
      </g>
    </svg>
  )
}
