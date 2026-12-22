import { useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { ImportResult } from '../types'

/**
 * POST /import/notion with the chosen CSV. Called twice with the same file: first
 * { dryRun: true } for the preview, then { dryRun: false } to import. The server keeps
 * nothing in between, so there is no half-finished import to clean up.
 *
 * Only a real import refreshes the app's data; a preview changes nothing.
 */
export function useNotionImport() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ file, dryRun }: { file: File; dryRun: boolean }) => {
      if (isDemo()) return demoApi.importNotion(dryRun)
      const form = new FormData()
      form.append('file', file)
      return api.post<ImportResult>('/import/notion', form, { query: { dry_run: dryRun } })
    },
    onSuccess: (result) => {
      if (result.dry_run) return
      for (const key of [
        queryKeys.applications.all,
        queryKeys.companies.all,
        queryKeys.stats.all,
        queryKeys.preferences.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}
