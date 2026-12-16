import { useSyncExternalStore } from 'react'

import { tokenStorage } from '../api/client'

/**
 * The current login token, or null. Re-renders when it changes: after login, after logout,
 * after a 401 clears it, or when another tab logs out.
 *
 * useSyncExternalStore is React's hook for reading a value that lives outside React
 * (here: localStorage/sessionStorage) and staying in sync with it.
 */
export default function useToken(): string | null {
  return useSyncExternalStore(tokenStorage.subscribe, tokenStorage.get, () => null)
}
