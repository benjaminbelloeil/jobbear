import { isDemo } from '../mode'

/**
 * The demo switch for a query, in one place.
 *
 * Real build: fetch from the API. Demo build: answer from sample/demoApi.ts instead, and
 * hand that answer over as `initialData` so the page renders with data on the very first
 * frame (no skeleton flash for data that is already in memory).
 *
 *   useQuery({ queryKey, ...fromApiOrDemo((signal) => api.get('/x', { signal }), () => demoApi.x()) })
 */
export function fromApiOrDemo<T>(
  fetchFromApi: (signal: AbortSignal) => Promise<T>,
  answerFromDemo: () => T,
) {
  if (isDemo()) {
    return {
      queryFn: () => Promise.resolve().then(answerFromDemo),
      // initialData runs while the hook renders. If the demo answer is an error (an unknown
      // application id), start with no data and let queryFn reject, so the page shows its
      // normal error or not-found state instead of crashing the render.
      initialData: () => {
        try {
          return answerFromDemo()
        } catch {
          return undefined
        }
      },
      // Refetch only when a demo mutation invalidates it; the answer can't change otherwise.
      staleTime: Infinity,
    }
  }
  return {
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchFromApi(signal),
    initialData: undefined,
  }
}
