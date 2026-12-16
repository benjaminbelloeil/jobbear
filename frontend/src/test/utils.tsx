/* eslint-disable react-refresh/only-export-components -- test helpers, never hot-reloaded */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'

/** A fresh query client per test: no retries (a failed request fails at once), no cache. */
export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  })
}

/** Render inside a router (starting at `route`) and a query client. */
export function renderWithProviders(
  ui: ReactElement,
  {
    route = '/',
    state,
    client = makeQueryClient(),
  }: { route?: string; state?: unknown; client?: QueryClient } = {},
) {
  const [pathname = '/', query] = route.split('?')
  const entry = { pathname, search: query ? `?${query}` : '', state }
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    ),
  }
}

/** Shows the current path, so a test can assert where navigation ended up. */
export function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname + location.search}</output>
}

type Reply = { status?: number; body?: unknown } | Error

/**
 * Replace fetch with a mock that answers by "METHOD /path" (query string ignored).
 * A route can be one reply, or a function of the request body. Unknown routes answer 404,
 * so a test never reaches a real server.
 */
export function mockFetch(routes: Record<string, Reply | ((body: unknown) => Reply)>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const key = `${init?.method ?? 'GET'} ${url.pathname}`
    // JSON bodies are parsed for the route; a file upload (FormData) is passed through.
    const body =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as unknown)
        : (init?.body ?? undefined)
    const route = routes[key]
    const reply = typeof route === 'function' ? route(body) : route
    if (reply instanceof Error) throw reply
    const status = reply?.status ?? (reply ? 200 : 404)
    const payload = reply?.body ?? (reply ? {} : { detail: `No mock for ${key}` })
    return new Response(status === 204 ? null : JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
