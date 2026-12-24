import { useMutation, useQuery } from '@tanstack/react-query'

import { api } from '../api/client'
import { leaveForGoogle, withAccount } from '../auth/googleSignIn'
import { isDemo } from '../mode'
import type { GoogleStart, SignInMethods } from '../types'

/** Marks the way you signed in last time on this browser. */
export function LastUsed({ onDark = false }: { onDark?: boolean }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${onDark ? 'bg-birch/15 text-birch-50' : 'bg-honey-50 text-bark-700 ring-1 ring-honey/40 ring-inset'}`}
    >
      Last used
    </span>
  )
}

/** Google's own mark. Its brand rules ask for these colors, so it is the one non-honey accent. */
function GoogleMark() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/**
 * "Continue with Google". Renders nothing until the server says it has a Google client, unless
 * `usedLast`: this browser signed in with it before, so it shows at once and nothing jumps.
 */
export default function GoogleButton({
  onLeave,
  onError,
  usedLast = false,
  email = null,
}: {
  onLeave: () => void
  onError: (error: unknown) => void
  usedLast?: boolean
  /** The Google account to open, when this browser remembers one. */
  email?: string | null
}) {
  const methods = useQuery({
    queryKey: ['sign-in-methods'],
    queryFn: () => api.get<SignInMethods>('/auth/methods'),
    enabled: !isDemo(),
    staleTime: Infinity,
  })
  const start = useMutation({
    mutationFn: () =>
      api.post<GoogleStart>('/auth/google/start', undefined, {
        signal: AbortSignal.timeout(15_000),
      }),
    onSuccess: (begun) => {
      onLeave()
      const url = email ? withAccount(begun.url, email) : begun.url
      if (!leaveForGoogle({ ...begun, url })) onError(new Error('Storage is blocked'))
    },
    onError,
  })

  if (!(methods.data?.google ?? (usedLast && methods.isPending))) return null
  return (
    <button
      type="button"
      className="btn-soft w-full py-3 aria-disabled:cursor-wait aria-disabled:opacity-70"
      aria-disabled={start.isPending || undefined}
      aria-busy={start.isPending || undefined}
      onClick={() => {
        if (!start.isPending) start.mutate()
      }}
    >
      <GoogleMark />
      {start.isPending ? 'Opening Google…' : 'Continue with Google'}
      {usedLast && !start.isPending && <LastUsed />}
    </button>
  )
}
