import { type ChangeEvent, useState } from 'react'

import { useUploadResume } from '../../hooks/useResumes'
import { errorMessage } from '../../lib/apiErrors'
import type { Resume } from '../../types'
import Icon from '../Icon'
import { pdfProblem } from './pdfFile'

/**
 * Pick a PDF and it uploads at once: nothing else to fill in, since the version is named
 * after the file and can be renamed later. A label around a file input, styled as a button.
 */
export default function ResumeUploadButton({
  label,
  className = 'btn-primary',
  onUploaded,
}: {
  label: string
  className?: string
  onUploaded?: (resume: Resume) => void
}) {
  const upload = useUploadResume()
  const [problem, setProblem] = useState<string | null>(null)

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Cleared so picking the same file again (after fixing it) still counts as a change.
    event.target.value = ''
    if (!file || upload.isPending) return
    const found = pdfProblem(file)
    setProblem(found)
    upload.reset()
    if (!found) upload.mutate(file, { onSuccess: onUploaded })
  }
  const message =
    problem ?? (upload.error ? errorMessage(upload.error, 'It wasn’t uploaded. Try again.') : '')

  return (
    <div>
      <label
        className={`${className} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bark has-focus-visible:outline-solid ${
          upload.isPending ? 'cursor-wait opacity-70' : ''
        }`}
      >
        <Icon name="upload" size={16} />
        {upload.isPending ? 'Uploading…' : label}
        <input
          type="file"
          accept="application/pdf,.pdf"
          onChange={pick}
          aria-busy={upload.isPending || undefined}
          className="sr-only"
        />
      </label>
      <p role="alert" className="mt-2 max-w-72 text-sm font-medium text-berry empty:hidden">
        {message}
      </p>
    </div>
  )
}
