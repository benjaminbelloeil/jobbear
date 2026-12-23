import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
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
}

function toForm({ name, file }: ResumeChanges) {
  const form = new FormData()
  if (name !== undefined) form.append('name', name)
  if (file) form.append('file', file)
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

/** PATCH /resumes/{id}: rename, replace the PDF, or both. */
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

/** GET /resumes/{id}/file, saved to the user's computer. */
export function useDownloadResume() {
  return useMutation({
    gcTime: 0,
    mutationFn: async (resume: Resume) =>
      saveFile(
        isDemo() ? demoApi.resumeFile(resume.id) : await api.blob(`/resumes/${resume.id}/file`),
        resume.file_name,
      ),
  })
}
