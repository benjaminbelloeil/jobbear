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
 * The login bear, rigged rather than drawn per pose. Each arm is a two-bone chain
 * (shoulder → elbow → paw): only the paw has a target, it moves there on a spring, and the
 * elbow is solved every frame. So every change of pose is one continuous, interruptible
 * motion, never a swap between drawings. Eyes open, close and look the same way.
 *
 *   sleeping  eyes shut, arms down, Z's
 *   watching  awake, eyes follow `look` (how far along the email you've typed)
 *   shy       both paws over the eyes (typing a password)
 *   peeking   one paw drops to the cheek (password shown)
 *   waving    right paw up and waving (at the Sign in button)
 */
export type LoginBearPose = 'sleeping' | 'watching' | 'shy' | 'peeking' | 'waving'

interface LoginBearProps {
  pose: LoginBearPose
  /** 0–1: where the eyes look along the field being typed in. */
  look?: number
  className?: string
  /** Trace a birch rim so the bark bear reads on a bark background. */
  outlined?: boolean
}

type Point = readonly [number, number]

// Artboard 240 × 280. Bone lengths are equal, so the reach is 2 × BONE.
const BONE = 44
const SHOULDER_L: Point = [82, 180]
const SHOULDER_R: Point = [158, 180]
const EYE_L: Point = [98, 96]
const EYE_R: Point = [142, 96]

const PAWS: Record<LoginBearPose, { left: Point; right: Point }> = {
  sleeping: { left: [68, 250], right: [172, 250] },
  watching: { left: [68, 250], right: [172, 250] },
  shy: { left: [EYE_L[0] + 2, EYE_L[1] + 2], right: [EYE_R[0] - 2, EYE_R[1] + 2] },
  peeking: { left: [86, 140], right: [EYE_R[0] - 2, EYE_R[1] + 2] },
  waving: { left: [68, 250], right: [210, 92] },
}
// The wave swings the raised paw between these two points.
const WAVE_ALT: Point = [196, 76]

const ARM_SPRING = { stiffness: 140, damping: 17, mass: 0.9 }
const EYE_SPRING = { stiffness: 420, damping: 32 }
const HEAD_SPRING = { stiffness: 120, damping: 16 }
const INSTANT = { stiffness: 2000, damping: 120 }

/** Two-bone IK: where the elbow sits for a paw at `target`, bending outwards. */
function solveElbow(shoulder: Point, target: Point, outward: -1 | 1): Point {
  const dx = target[0] - shoulder[0]
  const dy = target[1] - shoulder[1]
  const d = Math.min(Math.hypot(dx, dy), BONE * 2 - 0.01)
  const base = Math.atan2(dy, dx)
  const bend = Math.acos(d / (2 * BONE))
  const a = [base + bend, base - bend].map(
    (angle) =>
      [shoulder[0] + BONE * Math.cos(angle), shoulder[1] + BONE * Math.sin(angle)] as const,
  )
  // Pick the elbow that sits further out to the bear's side.
  return outward < 0 ? (a[0]![0] < a[1]![0] ? a[0]! : a[1]!) : a[0]![0] > a[1]![0] ? a[0]! : a[1]!
}

/** The paw clamped to the arm's reach, so a far target straightens the arm instead. */
function reach(shoulder: Point, target: Point): Point {
  const dx = target[0] - shoulder[0]
  const dy = target[1] - shoulder[1]
  const d = Math.hypot(dx, dy)
  const max = BONE * 2 - 0.01
  if (d <= max) return target
  return [shoulder[0] + (dx / d) * max, shoulder[1] + (dy / d) * max]
}

function Arm({
  shoulder,
  x,
  y,
  outward,
}: {
  shoulder: Point
  x: MotionValue<number>
  y: MotionValue<number>
  outward: -1 | 1
}) {
  const geometry = useTransform(() => {
    const paw = reach(shoulder, [x.get(), y.get()])
    const elbow = solveElbow(shoulder, paw, outward)
    const len = Math.hypot(paw[0] - elbow[0], paw[1] - elbow[1]) || 1
    const dir: Point = [(paw[0] - elbow[0]) / len, (paw[1] - elbow[1]) / len]
    return { paw, elbow, dir }
  })
  const d = useTransform(() => {
    const { paw, elbow } = geometry.get()
    return `M${shoulder[0]} ${shoulder[1]}L${elbow[0]} ${elbow[1]}L${paw[0]} ${paw[1]}`
  })
  const pawX = useTransform(() => geometry.get().paw[0])
  const pawY = useTransform(() => geometry.get().paw[1])
  // Three toe pads ahead of the palm, along the forearm and fanned across it: one path.
  const toes = useTransform(() => {
    const { paw, dir } = geometry.get()
    const perp: Point = [-dir[1], dir[0]]
    return [-6.5, 0, 6.5]
      .map((spread) => {
        const cx = paw[0] + dir[0] * 9 + perp[0] * spread
        const cy = paw[1] + dir[1] * 9 + perp[1] * spread
        return `M${cx - 3} ${cy}a3 3 0 1 0 6 0a3 3 0 1 0-6 0`
      })
      .join('')
  })

  return (
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      {/* A lighter edge first, so the arm still reads where it crosses the bark head. */}
      <motion.path d={d} className="stroke-bark-700" strokeWidth={28} />
      <motion.path d={d} className="stroke-bark" strokeWidth={23} />
      <motion.ellipse
        cx={pawX}
        cy={pawY}
        rx={15}
        ry={14}
        className="fill-bark stroke-bark-700"
        strokeWidth={2}
      />
      <motion.ellipse cx={pawX} cy={pawY} rx={6.5} ry={5.5} className="fill-honey/85" />
      <motion.path d={toes} className="fill-honey/85" stroke="none" />
    </g>
  )
}

export default function LoginBear({
  pose,
  look = 0.5,
  className = '',
  outlined = false,
}: LoginBearProps) {
  const reduce = useReducedMotion() ?? false
  const rimId = useId()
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

  const arm = reduce ? INSTANT : ARM_SPRING
  const paws = PAWS[pose]
  const right = pose === 'waving' && swing ? WAVE_ALT : paws.right
  const lx = useSpring(paws.left[0], arm)
  const ly = useSpring(paws.left[1], arm)
  const rx = useSpring(right[0], arm)
  const ry = useSpring(right[1], arm)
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
    lookX.set(pose === 'watching' ? -0.7 + look * 1.6 : pose === 'waving' ? 0.6 : 0)
    lookY.set(pose === 'watching' ? 0.6 : 0)
  }, [open, lookX, lookY, awake, blink, covered, pose, look])
  const eyeRy = useTransform(() => 1.3 + open.get() * 6.4)
  const leftEyeX = useTransform(() => EYE_L[0] + lookX.get() * 6)
  const rightEyeX = useTransform(() => EYE_R[0] + lookX.get() * 6)
  const eyeY = useTransform(() => EYE_L[1] + lookY.get() * 4)

  // The head turns a little towards whatever it's looking at, and dips when shy.
  const headCfg = reduce ? INSTANT : HEAD_SPRING
  const headTilt = useSpring(0, headCfg)
  const headDrop = useSpring(0, headCfg)
  useEffect(() => {
    headTilt.set(pose === 'watching' ? (look - 0.5) * 8 + 3 : pose === 'waving' ? -4 : 0)
    headDrop.set(pose === 'sleeping' ? 5 : 0)
  }, [headTilt, headDrop, pose, look])

  return (
    <svg viewBox="0 0 240 280" className={`overflow-visible ${className}`} aria-hidden="true">
      {outlined && (
        <defs>
          {/* Grow the silhouette evenly (blur the alpha, then threshold it) and paint it
              birch behind the bear. Fixed region with room for the raised arm. */}
          <filter id={rimId} filterUnits="userSpaceOnUse" x="-60" y="-60" width="360" height="400">
            <feGaussianBlur in="SourceAlpha" stdDeviation="3.4" result="soft" />
            <feComponentTransfer in="soft" result="grown">
              <feFuncA type="linear" slope="30" intercept="-0.9" />
            </feComponentTransfer>
            <feFlood className="bear-rim" />
            <feComposite in2="grown" operator="in" result="rim" />
            <feMerge>
              <feMergeNode in="rim" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
      )}
      <g filter={outlined ? `url(#${rimId})` : undefined}>
        {/* Body, breathing slowly */}
        <motion.g
          style={{ originX: '50%', originY: '100%' }}
          animate={reduce ? undefined : { scaleY: [1, 1.018, 1] }}
          transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
        >
          <ellipse cx="120" cy="226" rx="76" ry="56" className="fill-bark" />
          <ellipse cx="120" cy="236" rx="42" ry="34" className="fill-bark-700" />
        </motion.g>

        {/* Head */}
        <motion.g style={{ rotate: headTilt, y: headDrop, originX: '50%', originY: '85%' }}>
          <circle cx="60" cy="52" r="26" className="fill-bark" />
          <circle cx="60" cy="52" r="12" className="fill-honey" />
          <circle cx="180" cy="52" r="26" className="fill-bark" />
          <circle cx="180" cy="52" r="12" className="fill-honey" />
          <circle cx="120" cy="104" r="64" className="fill-bark" />
          <ellipse cx="120" cy="130" rx="30" ry="23" className="fill-honey" />
          <ellipse cx="120" cy="119" rx="10" ry="7" className="fill-bark" />
          <path
            d="M120 125v5M110 131q10 9 20 0"
            className="stroke-bark"
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
          <motion.ellipse cx={leftEyeX} cy={eyeY} rx={6.5} ry={eyeRy} className="fill-birch-50" />
          <motion.ellipse cx={rightEyeX} cy={eyeY} rx={6.5} ry={eyeRy} className="fill-birch-50" />
        </motion.g>

        {/* Arms last, so raised paws pass in front of the face. */}
        <Arm shoulder={SHOULDER_L} x={lx} y={ly} outward={-1} />
        <Arm shoulder={SHOULDER_R} x={rx} y={ry} outward={1} />

        <AnimatePresence>
          {!awake && !reduce && (
            <motion.g
              key="z"
              className="fill-honey font-display"
              fontWeight={800}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.2 } }}
            >
              {[
                { x: 182, y: 40, size: 24, delay: 0 },
                { x: 198, y: 20, size: 18, delay: 1 },
                { x: 212, y: 4, size: 13, delay: 2 },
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
      </g>
    </svg>
  )
}
