import { useEffect, useRef, useState } from 'react'

import { useResumeFile } from '../../hooks/useResumes'
import { renderPdfPage } from '../../lib/renderPdf'
import type { Resume } from '../../types'

/** Lines of a page nobody can read: while the real one loads, or when it can't be drawn. */
function BlankPage() {
  return (
    <span aria-hidden className="absolute inset-0 block p-[10%]">
      <span className="block h-[2.5%] w-2/5 rounded-full bg-bark/25" />
      {[90, 96, 72, 0, 94, 88, 60, 0, 92, 80, 95, 50].map((width, i) => (
        <span
          key={i}
          className="mt-[5%] block h-[1.2%] rounded-full bg-bark/10"
          style={{ width: `${width}%` }}
        />
      ))}
    </span>
  )
}

/** A page of the PDF itself, drawn at the width of its container. */
export default function ResumePage({
  resume,
  page = 1,
  width,
  onPages,
  decorative = false,
}: {
  resume: Resume
  page?: number
  /** Drawn width in CSS pixels: about the widest it will show. */
  width: number
  onPages?: (pages: number) => void
  /** The name is already next to it (a thumbnail in a labelled button). */
  decorative?: boolean
}) {
  const file = useResumeFile(resume)
  const holder = useRef<HTMLSpanElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    if (!file.data) return
    let current = true
    renderPdfPage(file.data, page, width).then(
      ({ canvas, pages }) => {
        if (!current) return
        canvas.className = 'block h-auto w-full'
        holder.current?.replaceChildren(canvas)
        setState('ready')
        onPages?.(pages)
      },
      () => {
        if (current) setState('failed')
      },
    )
    return () => {
      current = false
    }
  }, [file.data, page, width, onPages])

  const failed = state === 'failed' || file.isError
  const label = failed ? `${resume.name}: no preview` : `Page ${page} of ${resume.name}`
  return (
    <span
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative || undefined}
      aria-busy={(!failed && state === 'loading') || undefined}
      className={`relative block overflow-hidden bg-white ${state === 'ready' ? '' : 'aspect-[8.5/11]'}`}
    >
      {state !== 'ready' && <BlankPage />}
      <span ref={holder} className="block" />
      {failed && !decorative && (
        <span className="absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-control bg-birch-50 px-4 py-3 text-center text-sm text-bark-700">
          This PDF can’t be shown here. Download it to read it.
        </span>
      )}
    </span>
  )
}
