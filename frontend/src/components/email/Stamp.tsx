import { useId } from 'react'

import BearMark from '../BearMark'

// The teeth are 7 apart, so both sides hold a whole number of them.
const WIDTH = 56
const HEIGHT = 63
const TEETH = [
  ...Array.from({ length: WIDTH / 7 + 1 }, (_, i) => [i * 7, 0, i * 7, HEIGHT]),
  ...Array.from({ length: HEIGHT / 7 + 1 }, (_, i) => [0, i * 7, WIDTH, i * 7]),
].flatMap(([x1, y1, x2, y2]) => [
  [x1, y1],
  [x2, y2],
])

/**
 * JobBear's postage stamp: on when the email goes out, an empty place when it doesn't, postmarked
 * once it went. Decorative: the checkbox and the result say the same in words.
 */
export default function Stamp({
  state,
  className = '',
}: {
  state: 'on' | 'off' | 'sent'
  className?: string
}) {
  const mask = useId()
  return (
    <span aria-hidden className={`relative block h-[63px] w-14 shrink-0 ${className}`}>
      <span className="absolute inset-0.5 rounded-[4px] border-[1.5px] border-dashed border-birch-300" />
      <span
        className={`absolute inset-0 transition duration-300 ease-arrive motion-reduce:transition-none ${
          state === 'off' ? 'scale-125 rotate-6 opacity-0' : 'rotate-3'
        }`}
      >
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 h-full w-full">
          <mask id={mask}>
            <rect width={WIDTH} height={HEIGHT} fill="white" />
            {TEETH.map(([x, y], tooth) => (
              <circle key={tooth} cx={x} cy={y} r="2.2" fill="black" />
            ))}
          </mask>
          <rect width={WIDTH} height={HEIGHT} mask={`url(#${mask})`} className="fill-honey" />
          <rect x="7" y="7" width="42" height="49" rx="2" className="fill-honey-50" />
        </svg>
        <BearMark size={34} className="absolute top-3.5 left-[11px]" />
      </span>
      {state === 'sent' && (
        <svg
          viewBox="0 0 90 50"
          fill="none"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="absolute top-5 -left-11 w-[90px] postmark stroke-bark-700"
        >
          <circle cx="25" cy="25" r="22" />
          <circle cx="25" cy="25" r="16" />
          <path d="M18 25.5l5 5 9-10" strokeWidth="2.6" strokeLinejoin="round" />
          {[13, 21, 29, 37].map((y) => (
            <path key={y} d={`M50 ${y}q5-4 10 0t10 0 10 0 8 0`} />
          ))}
        </svg>
      )}
    </span>
  )
}
