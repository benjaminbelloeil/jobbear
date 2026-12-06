import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

import type { ApplicationStatus } from '../types'
import Icon from './Icon'
import StatusBadge from './StatusBadge'

/**
 * The login's left panel shows what JobBear does instead of telling it: an application
 * moving itself along as recruiter emails arrive, with an email match and the reply rate
 * floating beside it. Sample content only, purely decorative.
 */

const STEPS: { status: ApplicationStatus; note: string }[] = [
  { status: 'APPLIED', note: 'Applied through Greenhouse' },
  { status: 'OA', note: 'Assessment invite found in your inbox' },
  { status: 'INTERVIEWING', note: 'Interview invite found in your inbox' },
]
const WEEK = [3, 5, 4, 7, 6, 9]

const EASE = [0.16, 1, 0.3, 1] as const

export default function LoginShowcase() {
  const reduce = useReducedMotion() ?? false
  const [step, setStep] = useState(0)

  useEffect(() => {
    if (reduce) return
    const id = window.setInterval(() => setStep((s) => (s + 1) % STEPS.length), 2800)
    return () => window.clearInterval(id)
  }, [reduce])

  const current = STEPS[step]!
  const float = (distance: number, duration: number) =>
    reduce
      ? undefined
      : {
          y: [0, -distance, 0],
          transition: { duration, repeat: Infinity, ease: 'easeInOut' as const },
        }

  return (
    <div aria-hidden className="relative mx-auto h-60 w-full max-w-2xl select-none">
      {/* Faint dot grid behind the cards, fading out at the edges. */}
      <div className="demo-dots absolute -inset-10" />

      {/* The application card */}
      <motion.div
        className="absolute top-12 left-1/2 w-[21rem] -translate-x-1/2"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, delay: 0.5, ease: EASE }}
      >
        <motion.div
          animate={float(5, 6)}
          className="rounded-panel bg-birch-50 p-4 text-bark shadow-[0_30px_60px_-24px_rgba(0,0,0,0.7)]"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-control bg-honey-50 text-honey-800 ring-1 ring-honey/30 ring-inset">
              <Icon name="building" size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-display font-bold">Lumen Ledger</p>
              <p className="truncate text-xs text-bark-500">Backend Engineer · Remote</p>
            </div>
            <span className="relative grid">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={current.status}
                  initial={{ opacity: 0, y: 8, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.9 }}
                  transition={{ duration: 0.45, ease: EASE }}
                >
                  <StatusBadge status={current.status} />
                </motion.span>
              </AnimatePresence>
            </span>
          </div>

          {/* Progress through the stages, filling as it moves along */}
          <div className="mt-4 flex gap-1.5">
            {STEPS.map((s, i) => (
              <span
                key={s.status}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-birch-200"
              >
                <motion.span
                  className="block h-full rounded-full bg-honey"
                  initial={false}
                  animate={{ width: i <= step ? '100%' : '0%' }}
                  transition={{ duration: 0.6, ease: EASE }}
                />
              </span>
            ))}
          </div>

          <div className="mt-3 grid text-xs text-bark-500">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p
                key={current.note}
                className="flex items-center gap-1.5"
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.4, ease: EASE }}
              >
                <Icon name={step === 0 ? 'send' : 'mail'} size={13} className="text-honey-800" />
                {current.note}
              </motion.p>
            </AnimatePresence>
          </div>
        </motion.div>
      </motion.div>

      {/* An email the bear matched, tucked above the card */}
      <motion.div
        className="absolute top-0 left-2 sm:left-0"
        initial={{ opacity: 0, x: -20, rotate: -6 }}
        animate={{ opacity: 1, x: 0, rotate: -4 }}
        transition={{ duration: 0.8, delay: 0.75, ease: EASE }}
      >
        <motion.div
          animate={float(4, 5)}
          className="flex items-center gap-2.5 rounded-full bg-bark-700 py-2 pr-4 pl-2 text-sm text-birch-50 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.8)] ring-1 ring-birch/10"
        >
          <span className="relative grid h-7 w-7 place-items-center rounded-full bg-honey text-bark">
            <Icon name="mail" size={14} />
            <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-pine ring-2 ring-bark-700" />
          </span>
          Recruiter replied
          <span className="text-xs text-birch-300">2 min ago</span>
        </motion.div>
      </motion.div>

      {/* An insight from the per-source stats, below and to the left */}
      <motion.div
        className="absolute bottom-3 left-0 hidden sm:block"
        initial={{ opacity: 0, x: -20, rotate: -5 }}
        animate={{ opacity: 1, x: 0, rotate: -2 }}
        transition={{ duration: 0.8, delay: 1.1, ease: EASE }}
      >
        <motion.div
          animate={float(5, 6.5)}
          className="flex items-center gap-2.5 rounded-panel bg-bark-700 px-3.5 py-2.5 text-birch-50 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.8)] ring-1 ring-birch/10"
        >
          <span className="grid h-8 w-8 place-items-center rounded-control bg-pine text-birch-50">
            <Icon name="funnel" size={15} />
          </span>
          <span>
            <span className="block text-sm font-semibold">Referrals reply 4× more</span>
            <span className="block text-xs text-birch-300">than job boards, this month</span>
          </span>
        </motion.div>
      </motion.div>

      {/* This week's replies, below and to the right */}
      <motion.div
        className="absolute right-0 bottom-0"
        initial={{ opacity: 0, x: 20, rotate: 6 }}
        animate={{ opacity: 1, x: 0, rotate: 3 }}
        transition={{ duration: 0.8, delay: 0.95, ease: EASE }}
      >
        <motion.div
          animate={float(6, 7)}
          className="flex items-end gap-4 rounded-panel bg-birch-50 px-4 py-3 text-bark shadow-[0_24px_50px_-22px_rgba(0,0,0,0.75)]"
        >
          <div>
            <p className="text-xs text-bark-500">Reply rate</p>
            <p className="font-display text-2xl leading-none font-extrabold tabular-nums">31%</p>
          </div>
          <div className="flex h-9 items-end gap-1">
            {WEEK.map((value, i) => (
              <motion.span
                key={i}
                className="w-1.5 origin-bottom rounded-full bg-honey"
                style={{ height: `${(value / 9) * 100}%` }}
                initial={{ scaleY: 0 }}
                animate={{ scaleY: 1 }}
                transition={{ duration: 0.6, delay: 1.1 + i * 0.06, ease: EASE }}
              />
            ))}
          </div>
        </motion.div>
      </motion.div>
    </div>
  )
}
