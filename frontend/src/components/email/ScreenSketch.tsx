import type { ReactNode } from 'react'

import Icon from '../Icon'

/** One line of a sketched settings screen. `hot` is the control this step is about. */
export interface SketchRow {
  kind: 'button' | 'field' | 'choice' | 'text'
  label: string
  /** What's typed in a field. */
  value?: string
  on?: boolean
  hot?: boolean
}

export interface Sketch {
  /** Where the screen is, e.g. ['Settings', 'Mail', 'Rules']. */
  path: string[]
  rows: SketchRow[]
}

const hotRing = 'outline-2 outline-offset-3 outline-honey outline-solid'

function Row({ row }: { row: SketchRow }) {
  const ring = row.hot ? hotRing : ''
  let control: ReactNode
  if (row.kind === 'button') {
    control = (
      <span
        className={`inline-flex rounded-md px-3 py-1.5 text-xs font-semibold ${ring} ${
          row.hot ? 'bg-bark text-birch-50' : 'border border-birch-300 text-bark-500'
        }`}
      >
        {row.label}
      </span>
    )
  } else if (row.kind === 'field') {
    control = (
      <span className="block">
        <span className="block text-xs text-bark-500">{row.label}</span>
        <span
          className={`mt-1 block truncate rounded-md border border-birch-300 bg-white px-2.5 py-1.5 font-mono text-xs text-bark ${ring}`}
        >
          {row.value || '\u00a0'}
        </span>
      </span>
    )
  } else if (row.kind === 'choice') {
    control = (
      <span className={`inline-flex items-center gap-2 rounded-md text-xs text-bark-700 ${ring}`}>
        <span
          className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
            row.on ? 'border-bark bg-bark text-birch-50' : 'border-bark-400 bg-white'
          }`}
        >
          {row.on && <Icon name="check" size={11} />}
        </span>
        {row.label}
      </span>
    )
  } else {
    control = <span className="block text-xs leading-relaxed text-bark-500">{row.label}</span>
  }
  return <div className="min-w-0">{control}</div>
}

/**
 * A simplified drawing of the settings screen a step talks about, with the control to use
 * outlined in honey. Decorative: the step's text says the same thing in words.
 */
export default function ScreenSketch({ path, rows }: Sketch) {
  return (
    <div
      aria-hidden
      className="overflow-hidden rounded-xl border border-birch-300 bg-birch-50 select-none"
    >
      <p className="flex flex-wrap items-center gap-x-1.5 border-b border-birch-300 bg-birch-200/60 px-4 py-2 text-xs text-bark-500">
        {path.map((part, index) => (
          <span
            key={part}
            className={index === path.length - 1 ? 'font-semibold text-bark' : undefined}
          >
            {part}
            {index < path.length - 1 && <span className="ml-1.5 text-bark-400">/</span>}
          </span>
        ))}
      </p>
      <div className="space-y-3.5 px-4 py-4">
        {rows.map((row) => (
          <Row key={row.label} row={row} />
        ))}
      </div>
    </div>
  )
}
