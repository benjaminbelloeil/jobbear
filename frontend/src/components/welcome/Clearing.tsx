import BearCharacter, { type BearMood } from '../BearCharacter'
import HoneyJar from './HoneyJar'

/** A pine, drawn from its foot so it can be planted anywhere on the ground line. */
function Pine({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${scale})`}
      d="M0-100 20-66H11L30-36H18L38-4H5V6H-5V-4H-38L-18-36H-30L-11-66H-20Z"
      strokeLinejoin="round"
      strokeWidth="6"
    />
  )
}

/** The bear's spot on the bark panel: a clearing between the pines, and the jar it's filling. */
export default function Clearing({
  mood,
  done,
  total,
}: {
  mood: BearMood
  done: number
  total: number
}) {
  return (
    <div className="relative flex w-full items-end justify-center">
      <svg
        viewBox="0 0 400 220"
        aria-hidden
        className="absolute inset-x-0 -bottom-7 mx-auto w-full max-w-md"
      >
        <g className="fill-bark-700/40 stroke-bark-700/40">
          <Pine x={92} y={178} scale={1.05} />
          <Pine x={318} y={176} scale={1.25} />
        </g>
        <g className="fill-bark-700/70 stroke-bark-700/70">
          <Pine x={46} y={188} scale={1.4} />
          <Pine x={364} y={188} scale={0.95} />
        </g>
        <ellipse cx="200" cy="196" rx="196" ry="22" className="fill-bark-700" />
      </svg>
      <BearCharacter mood={mood} size={160} outlined className="relative" />
      <HoneyJar done={done} total={total} width={72} className="relative -mb-2 -ml-3 shrink-0" />
    </div>
  )
}
