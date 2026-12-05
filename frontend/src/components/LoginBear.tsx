import {
  AnimatePresence,
  motion,
  type MotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react'
import { useEffect, useId, useState } from 'react'

/**
 * The login bear: just the head, in a round frame above the form. Paws rise from the bottom
 * of the frame on springs, so every change of pose is one continuous, interruptible motion.
 *
 *   sleeping  eyes shut, Z's
 *   watching  awake, eyes follow `look` (how far along the email you've typed)
 *   shy       both paws over the eyes (typing a password)
 *   peeking   one paw drops (password shown)
 *   waving    a paw comes up and waves (at the Sign in button)
 */
export type LoginBearPose = 'sleeping' | 'watching' | 'shy' | 'peeking' | 'waving'

interface LoginBearProps {
  pose: LoginBearPose
  /** 0–1: where the eyes look along the field being typed in. */
  look?: number
  className?: string
}

type Point = readonly [number, number]

// Artboard 200 × 200, framed by a circle at its center.
const EYE_L: Point = [82, 108]
const EYE_R: Point = [118, 108]
// Forearms grow from below the frame; only the part inside the circle shows.
const BASE_L: Point = [62, 240]
const BASE_R: Point = [138, 240]
const HIDDEN_L: Point = [62, 236]
const HIDDEN_R: Point = [138, 236]

const PAWS: Record<LoginBearPose, { left: Point; right: Point }> = {
  sleeping: { left: HIDDEN_L, right: HIDDEN_R },
  watching: { left: HIDDEN_L, right: HIDDEN_R },
  shy: { left: [EYE_L[0], EYE_L[1] + 3], right: [EYE_R[0], EYE_R[1] + 3] },
  peeking: { left: [70, 160], right: [EYE_R[0], EYE_R[1] + 3] },
  waving: { left: HIDDEN_L, right: [158, 132] },
}
// The wave swings the raised paw between these two points.
const WAVE_ALT: Point = [150, 118]

const PAW_SPRING = { stiffness: 150, damping: 16, mass: 0.9 }
const EYE_SPRING = { stiffness: 420, damping: 32 }
const INSTANT = { stiffness: 2000, damping: 120 }

function Paw({ base, x, y }: { base: Point; x: MotionValue<number>; y: MotionValue<number> }) {
  const arm = useTransform(() => `M${base[0]} ${base[1]}L${x.get()} ${y.get()}`)
  // Toe pads fan out above the palm, tilted the way the forearm points.
  const toes = useTransform(() => {
    const dx = x.get() - base[0]
    const dy = y.get() - base[1]
    const len = Math.hypot(dx, dy) || 1
    const dir: Point = [dx / len, dy / len]
    const perp: Point = [-dir[1], dir[0]]
    return [-6.5, 0, 6.5]
      .map((spread) => {
        const cx = x.get() + dir[0] * 9 + perp[0] * spread
        const cy = y.get() + dir[1] * 9 + perp[1] * spread
        return `M${cx - 3} ${cy}a3 3 0 1 0 6 0a3 3 0 1 0-6 0`
      })
      .join('')
  })
  return (
    <g strokeLinecap="round" fill="none">
      <motion.path d={arm} className="stroke-bark-700" strokeWidth={27} />
      <motion.path d={arm} className="stroke-bark" strokeWidth={22} />
      <motion.ellipse
        cx={x}
        cy={y}
        rx={15}
        ry={14}
        className="fill-bark stroke-bark-700"
        strokeWidth={2}
      />
      <motion.ellipse cx={x} cy={y} rx={6.5} ry={5.5} className="fill-honey/85" />
      <motion.path d={toes} className="fill-honey/85" stroke="none" />
    </g>
  )
}

export default function LoginBear({ pose, look = 0.5, className = '' }: LoginBearProps) {
  const reduce = useReducedMotion() ?? false
  const clipId = useId()
  const awake = pose !== 'sleeping'
  const covered = pose === 'shy'

  // Blink every few seconds while awake and not hiding its eyes.
  const [blink, setBlink] = useState(false)
  useEffect(() => {
    if (!awake || reduce) return
    let timer = 0
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setBlink(true)
          timer = window.setTimeout(() => {
            setBlink(false)
            schedule()
          }, 130)
        },
        2600 + Math.random() * 2600,
      )
    }
    schedule()
    return () => window.clearTimeout(timer)
  }, [awake, reduce])

  // The waving paw swings between two points while waving.
  const [swing, setSwing] = useState(false)
  useEffect(() => {
    if (pose !== 'waving' || reduce) return
    const id = window.setInterval(() => setSwing((s) => !s), 300)
    return () => window.clearInterval(id)
  }, [pose, reduce])

  const pawCfg = reduce ? INSTANT : PAW_SPRING
  const paws = PAWS[pose]
  const right = pose === 'waving' && swing ? WAVE_ALT : paws.right
  const lx = useSpring(paws.left[0], pawCfg)
  const ly = useSpring(paws.left[1], pawCfg)
  const rx = useSpring(right[0], pawCfg)
  const ry = useSpring(right[1], pawCfg)
  useEffect(() => {
    lx.set(paws.left[0])
    ly.set(paws.left[1])
    rx.set(right[0])
    ry.set(right[1])
  }, [lx, ly, rx, ry, paws, right])

  // Eyes: how open (0–1) and where they look (−1 left … 1 right).
  const eyeCfg = reduce ? INSTANT : EYE_SPRING
  const open = useSpring(0, eyeCfg)
  const lookX = useSpring(0, eyeCfg)
  const lookY = useSpring(0, eyeCfg)
  useEffect(() => {
    open.set(awake && !blink && !covered ? 1 : 0)
    lookX.set(pose === 'watching' ? -0.8 + look * 1.6 : 0)
    lookY.set(pose === 'watching' ? 0.7 : 0)
  }, [open, lookX, lookY, awake, blink, covered, pose, look])
  const eyeRy = useTransform(() => 1.2 + open.get() * 5.6)
  const leftEyeX = useTransform(() => EYE_L[0] + lookX.get() * 5)
  const rightEyeX = useTransform(() => EYE_R[0] + lookX.get() * 5)
  const eyeY = useTransform(() => EYE_L[1] + lookY.get() * 3.5)
  // The head follows its eyes a little, so looking reads as the whole bear turning.
  const headX = useTransform(() => lookX.get() * 3)

  return (
    <svg viewBox="0 0 200 200" className={`overflow-visible ${className}`} aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <circle cx="100" cy="100" r="96" />
        </clipPath>
      </defs>

      {/* The frame: a warm honey disc the bear sits in. */}
      <circle cx="100" cy="100" r="96" className="fill-honey-50" />
      <circle cx="100" cy="100" r="95" fill="none" className="stroke-honey/40" strokeWidth="2" />

      <g clipPath={`url(#${clipId})`}>
        <motion.g style={{ x: headX }}>
          {/* Shoulders peek in at the bottom, so the head isn't floating. */}
          <ellipse cx="100" cy="214" rx="80" ry="44" className="fill-bark" />
          <circle cx="50" cy="66" r="22" className="fill-bark" />
          <circle cx="50" cy="66" r="10" className="fill-honey" />
          <circle cx="150" cy="66" r="22" className="fill-bark" />
          <circle cx="150" cy="66" r="10" className="fill-honey" />
          <circle cx="100" cy="114" r="56" className="fill-bark" />
          <ellipse cx="100" cy="137" rx="26" ry="20" className="fill-honey" />
          <ellipse cx="100" cy="127" rx="8.5" ry="6" className="fill-bark" />
          <path
            d="M100 132v4M91 137q9 8 18 0"
            className="stroke-bark"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
          <motion.ellipse cx={leftEyeX} cy={eyeY} rx={5.6} ry={eyeRy} className="fill-birch-50" />
          <motion.ellipse cx={rightEyeX} cy={eyeY} rx={5.6} ry={eyeRy} className="fill-birch-50" />
        </motion.g>

        <Paw base={BASE_L} x={lx} y={ly} />
        <Paw base={BASE_R} x={rx} y={ry} />
      </g>

      <AnimatePresence>
        {!awake && !reduce && (
          <motion.g
            key="z"
            className="fill-honey-600 font-display"
            fontWeight={800}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
          >
            {[
              { x: 160, y: 40, size: 22, delay: 0 },
              { x: 176, y: 22, size: 17, delay: 1 },
              { x: 190, y: 6, size: 12, delay: 2 },
            ].map((z) => (
              <motion.text
                key={z.x}
                x={z.x}
                y={z.y}
                fontSize={z.size}
                animate={{ opacity: [0, 1, 0], x: [0, 8], y: [8, -12] }}
                transition={{ duration: 3, repeat: Infinity, delay: z.delay, ease: 'easeOut' }}
              >
                z
              </motion.text>
            ))}
          </motion.g>
        )}
      </AnimatePresence>
    </svg>
  )
}
