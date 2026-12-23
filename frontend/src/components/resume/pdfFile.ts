/** The same limits as backend/app/services/resumes.py, checked before sending. */
const MAX_BYTES = 5 * 1024 * 1024

/** Why this file can't be uploaded, or null when it can. The server checks again. */
export function pdfProblem(file: File): string | null {
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    return 'That isn’t a PDF. Export your resume as PDF and upload that.'
  }
  return file.size > MAX_BYTES ? 'That file is larger than 5 MB. Export a smaller PDF.' : null
}
