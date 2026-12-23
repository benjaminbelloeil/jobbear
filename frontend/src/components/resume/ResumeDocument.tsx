import { useEffect, useState } from 'react'

import { useResumeFile } from '../../hooks/useResumes'
import type { Resume } from '../../types'
import Icon from '../Icon'
import ResumePage from './ResumePage'

/** The resume as the company sees it: the PDF's own pages, one at a time. */
export default function ResumeDocument({ resume }: { resume: Resume }) {
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const file = useResumeFile(resume)
  const [url, setUrl] = useState<string>()

  // An address for the file already in memory, so "Open full size" needs no download.
  useEffect(() => {
    if (!file.data) return
    const made = URL.createObjectURL(file.data)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- made and revoked as a pair
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file.data])

  return (
    <figure className="min-w-0">
      <div className="overflow-hidden rounded-md shadow-[0_24px_48px_-28px_rgba(42,31,25,0.65)] ring-1 ring-birch-300">
        <ResumePage resume={resume} page={page} width={720} onPages={setPages} />
      </div>
      <figcaption className="mt-3 flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm text-bark-500">
        {pages > 1 ? (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((n) => n - 1)}
              disabled={page === 1}
              aria-label="Previous page"
              className="btn-ghost px-2.5"
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <span aria-live="polite" className="tabular-nums">
              Page {page} of {pages}
            </span>
            <button
              type="button"
              onClick={() => setPage((n) => n + 1)}
              disabled={page === pages}
              aria-label="Next page"
              className="btn-ghost px-2.5"
            >
              <Icon name="chevronRight" size={16} />
            </button>
          </span>
        ) : (
          <span className="truncate">{resume.file_name}</span>
        )}
        {url && (
          <a href={url} target="_blank" rel="noreferrer" className="btn-ghost">
            <Icon name="external" size={15} />
            Open full size
          </a>
        )}
      </figcaption>
    </figure>
  )
}
