import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { readPdfText } from '../lib/renderPdf'
import { saveFile } from '../lib/saveFile'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { Resume } from '../types'
import { fromApiOrDemo } from './demoQuery'

/** GET /resumes: every version with its numbers, the most recently changed first. */
export function useResumes() {
  return useQuery({
    queryKey: queryKeys.resumes.all,
    ...fromApiOrDemo(
      (signal) => api.get<Resume[]>('/resumes', { signal }),
      () => demoApi.resumes(),
    ),
  })
}

export interface ResumeChanges {
  name?: string
  file?: File
  is_default?: boolean
}

function toForm({ name, file, is_default }: ResumeChanges) {
  const form = new FormData()
  if (name !== undefined) form.append('name', name)
  if (file) form.append('file', file)
  if (is_default !== undefined) form.append('is_default', String(is_default))
  return form
}

/** POST /resumes: a new version, named after the file. */
export function useUploadResume() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) =>
      isDemo() ? demoApi.addResume(file) : api.post<Resume>('/resumes', toForm({ file })),
    // Put it in the list at once, so a picker can select it before the refetch.
    onSuccess: (resume) => {
      queryClient.setQueryData<Resume[]>(queryKeys.resumes.all, (rows) => [
        resume,
        ...(rows ?? []).filter((row) => row.id !== resume.id),
      ])
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
    },
  })
}

/** PATCH /resumes/{id}: rename, replace the PDF, or make it the default. */
export function useUpdateResume(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (changes: ResumeChanges) =>
      isDemo()
        ? demoApi.updateResume(id, changes)
        : api.patch<Resume>(`/resumes/${id}`, toForm(changes)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all }),
  })
}

/** DELETE /resumes/{id}. Its applications stay, with no resume recorded. */
export function useDeleteResume(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => (isDemo() ? demoApi.deleteResume(id) : api.delete(`/resumes/${id}`)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.resumes.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all })
    },
  })
}

const fetchFile = async (resume: Resume): Promise<Blob> =>
  isDemo() ? demoApi.resumeFile(resume.id) : api.blob(`/resumes/${resume.id}/file`)

/** GET /resumes/{id}/file, to draw its pages. Kept until the version changes. */
export function useResumeFile(resume: Resume) {
  return useQuery({
    queryKey: queryKeys.resumeFiles.one(resume.id, resume.updated_at),
    queryFn: () => fetchFile(resume),
    staleTime: Infinity,
  })
}

/**
 * The words in a resume, for the keyword match. Read in the browser: neither the file nor its
 * text goes anywhere. Kept until the version changes.
 */
export function useResumeText(resume: Resume | undefined, wanted: boolean) {
  return useQuery({
    queryKey: queryKeys.resumeText.one(resume?.id ?? 0, resume?.updated_at ?? ''),
    queryFn: resume && wanted ? async () => readPdfText(await fetchFile(resume)) : skipToken,
    staleTime: Infinity,
  })
}

/** GET /resumes/{id}/file, saved to the user's computer. */
export function useDownloadResume() {
  return useMutation({
    gcTime: 0,
    mutationFn: async (resume: Resume) => saveFile(await fetchFile(resume), resume.file_name),
  })
}
