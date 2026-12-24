import { useSyncExternalStore } from 'react'

import { api } from '../api/client'
import type { Me } from '../types'
import { remembered } from './googleSignIn'

/*
 * How this browser last signed in, so /login can offer the same way again.
 *
 * It is a shortcut, never a key: it holds no token, and signing in still needs the email link
 * or Google. The address is kept only when "Keep me signed in" was ticked, so a shared
 * computer never shows the next person whose account was used. The method alone says nothing
 * about anyone, so it is always kept.
 */
export type SignInMethod = 'google' | 'email'

export interface LastSignIn {
  method: SignInMethod
  email: string | null
}

export const LAST_SIGN_IN_KEY = 'jobbear.last-sign-in'

const listeners = new Set<() => void>()

function read(): string | null {
  try {
    return localStorage.getItem(LAST_SIGN_IN_KEY)
  } catch {
    return null
  }
}

function write(last: LastSignIn | null) {
  try {
    if (last) localStorage.setItem(LAST_SIGN_IN_KEY, JSON.stringify(last))
    else localStorage.removeItem(LAST_SIGN_IN_KEY)
  } catch {
    // Storage blocked: /login just looks like a first visit.
  }
  listeners.forEach((listener) => listener())
}

function parse(raw: string | null): LastSignIn | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<LastSignIn> | null
    if (value?.method !== 'google' && value?.method !== 'email') return null
    return {
      method: value.method,
      email: typeof value.email === 'string' && value.email ? value.email : null,
    }
  } catch {
    return null
  }
}

export const lastSignIn = {
  get: () => parse(read()),
  forget: () => write(null),
  /**
   * Call right after storing the session. The method is saved at once; the address comes from
   * the server, because the link may have been asked for in another browser and Google never
   * tells this page. Failing to get it only costs the shortcut, so it stays silent.
   */
  async save(method: SignInMethod): Promise<void> {
    write({ method, email: null })
    if (!remembered()) return
    try {
      const { email } = await api.get<Me>('/auth/me')
      write({ method, email })
    } catch {
      // The method alone is still useful.
    }
  },
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** The last sign-in on this browser, or null. Re-renders when it changes or is forgotten. */
export function useLastSignIn(): LastSignIn | null {
  return parse(useSyncExternalStore(subscribe, read, () => null))
}
