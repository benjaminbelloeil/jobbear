import type { CSSProperties, ReactNode } from 'react'
import { siGmail } from 'simple-icons'

import BearMark from '../BearMark'
import Icon from '../Icon'
import OutlookMark from '../OutlookMark'
import StatusBadge from '../StatusBadge'

// One small picture per setup step, made from the app's own pieces. They're examples, not
// the user's data, so they're hidden from screen readers: the text beside them says it all.
// Motion comes from the `.scene.play` rules in index.css, and stops with reduced motion.

const at = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties

const sheet =
  'rounded-control bg-white ring-1 ring-birch-200 shadow-[0_14px_30px_-18px_rgba(42,31,25,0.5)]'

/** A short honey elbow from one sheet down to the next. */
function Elbow({ delay }: { delay: number }) {
  return (
    <span
      data-a="in"
      style={at(delay)}
      className="ml-6 block h-5 w-6 rounded-bl-xl border-b-[3px] border-l-[3px] border-honey sm:ml-9 sm:w-9"
    />
  )
}

function Sheet({
  icon,
  delay,
  className = '',
  children,
}: {
  icon: ReactNode
  delay: number
  className?: string
  children: ReactNode
}) {
  return (
    <div
      data-a="drop"
      style={at(delay)}
      className={`${sheet} flex items-center gap-3 px-4 py-3 ${className}`}
    >
      {icon}
      {children}
    </div>
  )
}

/** Hello: what one email turns into. */
export function OneEmailScene() {
  return (
    <div aria-hidden className="scene play mt-9">
      <Sheet
        delay={250}
        className="max-w-md"
        icon={<Icon name="mail" size={18} className="shrink-0 text-bark-500" />}
      >
        <span className="min-w-0">
          <span className="block truncate font-medium text-bark">Scheduling your interview</span>
          <span className="block truncate text-sm text-bark-500">
            Tidepool: “Does Thursday at 2 pm work?”
          </span>
        </span>
      </Sheet>
      <Elbow delay={750} />
      <Sheet
        delay={900}
        className="-mt-2 ml-12 max-w-md sm:ml-[4.5rem]"
        icon={<BearMark size={26} />}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-bark">Tidepool</span>
          <span className="block truncate text-sm text-bark-500">Junior Backend Developer</span>
        </span>
        <span className="grid shrink-0 justify-items-end">
          <span data-a="out" style={at(1500)} className="col-start-1 row-start-1 opacity-0">
            <StatusBadge status="APPLIED" />
          </span>
          <span data-a="pop" style={at(1600)} className="col-start-1 row-start-1">
            <StatusBadge status="INTERVIEWING" />
          </span>
        </span>
      </Sheet>
      <div className="ml-12 sm:ml-[4.5rem]">
        <Elbow delay={1900} />
        <Sheet
          delay={2050}
          className="-mt-2 ml-12 max-w-xs sm:ml-[4.5rem]"
          icon={
            <span className="grid w-10 shrink-0 overflow-hidden rounded-lg text-center ring-1 ring-birch-300">
              <span className="bg-honey text-[0.625rem] leading-4 font-bold text-bark">THU</span>
              <span className="font-display text-lg leading-6 font-bold text-bark">14</span>
            </span>
          }
        >
          <span className="min-w-0">
            <span className="block truncate font-medium text-bark">Interview, 2 pm</span>
            <span className="block truncate text-sm text-bark-500">On your calendar</span>
          </span>
        </Sheet>
      </div>
    </div>
  )
}

function Stop({ delay, label, children }: { delay: number; label: string; children: ReactNode }) {
  return (
    <div
      data-a="pop"
      style={at(delay)}
      className="grid min-w-0 justify-items-center gap-2 text-center"
    >
      <span className="flex h-14 items-center">{children}</span>
      <span className="text-xs font-medium text-bark-700 sm:text-sm">{label}</span>
    </div>
  )
}

/** The dashed way between two stops, with an envelope part-way along. */
function Way({ delay }: { delay: number }) {
  return (
    <div className="relative mb-7 h-7 min-w-3 flex-1">
      <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-birch-300" />
      <span
        data-a="travel"
        style={at(delay)}
        className="absolute inset-0 m-auto hidden h-7 w-9 place-items-center rounded-md bg-honey text-bark sm:grid"
      >
        <Icon name="mail" size={15} />
      </span>
    </div>
  )
}

/** Email: from your inbox, through your own address, to the tracker. */
export function EmailWayScene() {
  return (
    <div aria-hidden className="scene play mt-7 flex max-w-lg items-center gap-2 sm:gap-4">
      <Stop delay={150} label="Your inbox">
        <span className={`${sheet} z-10 grid h-12 w-12 place-items-center`}>
          <svg viewBox="0 0 24 24" width={22} height={22}>
            <path d={siGmail.path} fill={`#${siGmail.hex}`} />
          </svg>
        </span>
        <span className={`${sheet} -ml-3 grid h-12 w-12 place-items-center`}>
          <OutlookMark />
        </span>
      </Stop>
      <Way delay={500} />
      <Stop delay={750} label="JobBear reads">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-bark">
          <BearMark size={36} />
        </span>
      </Stop>
      <Way delay={1050} />
      <Stop delay={1300} label="Status moves">
        <StatusBadge status="INTERVIEWING" />
      </Stop>
    </div>
  )
}

/** Applications: a scattered list becomes tidy rows. */
export function GatherScene() {
  const cards = [
    { company: 'Northwind Labs', status: 'APPLIED', tilt: '-rotate-3 sm:translate-y-2' },
    { company: 'Tidepool', status: 'INTERVIEWING', tilt: 'z-10 -translate-y-1' },
    { company: 'Halcyon Data', status: 'OFFER', tilt: 'rotate-3 sm:translate-y-2' },
  ] as const
  return (
    <div aria-hidden className="scene play mt-8 flex max-w-lg justify-center px-2">
      {cards.map(({ company, status, tilt }, index) => (
        <div key={company} className={`relative -mx-2 min-w-0 flex-1 sm:-mx-1.5 ${tilt}`}>
          <div
            data-a="drop"
            style={at(200 + index * 160)}
            className={`${sheet} py-3 pr-3 ${index === 2 ? 'pl-6' : 'pl-3 sm:pl-4'}`}
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-honey-50 font-display font-bold text-honey-800">
              {company[0]}
            </span>
            <span className="mt-2 block truncate text-sm font-medium text-bark">{company}</span>
            <StatusBadge status={status} className="mt-1.5" />
          </div>
        </div>
      ))}
    </div>
  )
}
