import { useMutation } from '@tanstack/react-query'
import type { FormEventHandler } from 'react'

import type { WaitlistStatus } from '../components/landing/WaitlistForm'

/**
 * Same-origin endpoint served by the Cloudflare Worker (frontend/worker/waitlist.ts), not the
 * Python API: the landing page has to take signups before any backend is hosted.
 */
export const WAITLIST_URL = '/api/waitlist'

interface WaitlistSignup {
  email: string
  pass: string
  /** Honeypot: hidden from people, so only bots fill it. */
  website: string
}

async function reserve(signup: WaitlistSignup): Promise<void> {
  const response = await fetch(WAITLIST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signup),
    // Give up after 15 s, so a hung request shows the error instead of "Reserving…" forever.
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`Waitlist answered ${response.status}`)
}

/** Submit handler and form state for the founding-price waitlist (6.10b). */
export function useWaitlist(): {
  status: WaitlistStatus
  onSubmit: FormEventHandler<HTMLFormElement>
} {
  const mutation = useMutation({ mutationFn: reserve })

  const onSubmit: FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault()
    // The form stays focusable while sending (see WaitlistForm), so ignore a second submit.
    if (mutation.isPending) return
    const data = new FormData(event.currentTarget)
    mutation.mutate({
      email: String(data.get('email') ?? '').trim(),
      pass: String(data.get('pass') ?? 'season'),
      website: String(data.get('website') ?? ''),
    })
  }

  const status: WaitlistStatus = mutation.isPending
    ? 'sending'
    : mutation.isSuccess
      ? 'done'
      : mutation.isError
        ? 'error'
        : 'idle'

  return { status, onSubmit }
}
