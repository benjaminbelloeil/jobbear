import { useMutation } from '@tanstack/react-query'

import { api } from '../api/client'
import { isDemo } from '../mode'
import { demoApi } from '../sample/demoApi'
import type { PostingRead } from '../types'

/** POST /postings/lookup: what a Greenhouse, Lever, Ashby or Workable link says. Saves nothing. */
export function usePostingLookup() {
  return useMutation({
    mutationFn: async (url: string) =>
      isDemo() ? demoApi.lookUpPosting() : api.post<PostingRead>('/postings/lookup', { url }),
  })
}
