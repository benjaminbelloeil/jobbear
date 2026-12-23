// Typed fetch wrapper: base URL, JSON encoding, bearer token, and error normalisation.

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'
const TOKEN_KEY = 'jobbear.token'

export class ApiError extends Error {
  readonly status: number
  readonly detail: unknown

  constructor(status: number, detail: unknown) {
    super(typeof detail === 'string' ? detail : `Request failed with status ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

/*
 * Where the login token lives.
 *
 * - "Keep me signed in" ticked → localStorage (survives closing the browser).
 * - Not ticked → sessionStorage (gone when the browser closes).
 * Both use the key `jobbear.token`; get() checks both, clear() empties both.
 *
 * Anything can subscribe() to hear when the token appears or disappears. The route guard
 * uses it: when a request answers 401, request() below clears the token, the guard
 * re-renders, and the user lands on /login wherever they were. The browser's `storage` event
 * also fires it, so logging out in one tab logs out the others.
 */
type Listener = () => void
const listeners = new Set<Listener>()
const notify = () => listeners.forEach((listener) => listener())

function readStore(store: () => Storage): string | null {
  try {
    return store().getItem(TOKEN_KEY)
  } catch {
    // Storage can be blocked (privacy settings); treat it as logged out.
    return null
  }
}

export const tokenStorage = {
  get(): string | null {
    return readStore(() => localStorage) ?? readStore(() => sessionStorage)
  },
  /** Store the token. Returns false if the browser refused (storage blocked or full). */
  set(token: string, { remember = true }: { remember?: boolean } = {}): boolean {
    try {
      // Only one copy at a time, so clear() and get() never disagree.
      sessionStorage.removeItem(TOKEN_KEY)
      localStorage.removeItem(TOKEN_KEY)
      const store = remember ? localStorage : sessionStorage
      store.setItem(TOKEN_KEY, token)
    } catch {
      return false
    }
    notify()
    return true
  },
  clear(): void {
    const had = tokenStorage.get() !== null
    try {
      localStorage.removeItem(TOKEN_KEY)
      sessionStorage.removeItem(TOKEN_KEY)
    } catch {
      // Blocked storage: nothing was stored.
    }
    if (had) notify()
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener)
    const onStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_KEY || event.key === null) listener()
    }
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  },
}

type Query = Record<string, string | number | boolean | (string | number)[] | null | undefined>

interface RequestOptions {
  body?: unknown
  query?: Query
  signal?: AbortSignal
  /** Read the answer as a file instead of JSON. */
  asBlob?: boolean
}

function buildUrl(path: string, query?: Query): string {
  const url = new URL(path, API_URL)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) value.forEach((v) => url.searchParams.append(key, String(v)))
    else url.searchParams.set(key, String(value))
  }
  return url.toString()
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  // Remember which token this request carried (see the 401 check below).
  const token = tokenStorage.get()
  if (token) headers.Authorization = `Bearer ${token}`
  // A file upload (FormData) goes as is, with no Content-Type: the browser writes it,
  // including the multipart boundary. Anything else is sent as JSON.
  const isForm = options.body instanceof FormData
  if (options.body !== undefined && !isForm) headers['Content-Type'] = 'application/json'

  const response = await fetch(buildUrl(path, options.query), {
    method,
    headers,
    body: isForm
      ? (options.body as FormData)
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
    signal: options.signal,
  })

  // The token expired or was revoked: drop it. Subscribers (the route guard) send the user
  // to /login. The wrong-password 401 from /auth/login has no token, so nothing happens.
  // Only clear the token this request sent: a slow request from an old session that answers
  // 401 after you signed in again must not log the new session out.
  if (response.status === 401 && token !== null && tokenStorage.get() === token) {
    tokenStorage.clear()
  }

  if (!response.ok) {
    let detail: unknown = response.statusText
    try {
      const data = (await response.json()) as { detail?: unknown }
      detail = data.detail ?? data
    } catch {
      // Non-JSON error body; keep statusText.
    }
    throw new ApiError(response.status, detail)
  }

  if (response.status === 204) return undefined as T
  if (options.asBlob) return (await response.blob()) as T
  return (await response.json()) as T
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('GET', path, options),
  blob: (path: string) => request<Blob>('GET', path, { asBlob: true }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('POST', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('PATCH', path, { ...options, body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, 'body'>) =>
    request<T>('DELETE', path, options),
}
