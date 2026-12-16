import { act, fireEvent, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { api, tokenStorage } from '../api/client'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import RequireAuth from './RequireAuth'

/** A protected page with a button that calls the API, to trigger a 401 mid-session. */
function ProtectedPage() {
  return (
    <>
      <h1>Dashboard page</h1>
      <button type="button" onClick={() => void api.get('/stats/summary').catch(() => {})}>
        load
      </button>
    </>
  )
}

function renderApp(route = '/dashboard') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/login" element={<h1>Login page</h1>} />
        <Route element={<RequireAuth />}>
          <Route path="/dashboard" element={<ProtectedPage />} />
        </Route>
      </Routes>
      <LocationProbe />
    </>,
    { route },
  )
}

describe('RequireAuth', () => {
  it('sends a logged-out visitor to /login', () => {
    renderApp('/dashboard?tab=week')
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })

  it('shows the page when there is a token', () => {
    tokenStorage.set('a-token')
    renderApp()
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
  })

  it('lets anyone in on a demo build, with no token', () => {
    vi.stubEnv('VITE_DEMO', 'true')
    renderApp()
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
  })

  it('logs out and redirects when the API answers 401 later (expired token)', async () => {
    tokenStorage.set('expired-token')
    mockFetch({ 'GET /stats/summary': { status: 401, body: { detail: 'Token expired' } } })
    renderApp()

    fireEvent.click(screen.getByRole('button', { name: 'load' }))

    expect(await screen.findByRole('heading', { name: 'Login page' })).toBeInTheDocument()
    expect(tokenStorage.get()).toBeNull()
  })

  it('a late 401 from an old session does not log out the new one', async () => {
    tokenStorage.set('old-token')
    let answer: (value: Response) => void = () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve
          }),
      ),
    )
    renderApp()
    fireEvent.click(screen.getByRole('button', { name: 'load' }))

    // The user logs out and back in while that request is still in flight…
    act(() => {
      tokenStorage.clear()
      tokenStorage.set('new-token')
    })
    // …then the old request answers 401.
    await act(async () => {
      answer(new Response(JSON.stringify({ detail: 'expired' }), { status: 401 }))
      await Promise.resolve()
    })

    expect(tokenStorage.get()).toBe('new-token')
    expect(screen.getByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
  })

  it('redirects when the token is removed in another tab', () => {
    tokenStorage.set('a-token')
    renderApp()
    act(() => {
      localStorage.removeItem('jobbear.token')
      window.dispatchEvent(new StorageEvent('storage', { key: 'jobbear.token' }))
    })
    expect(screen.getByRole('heading', { name: 'Login page' })).toBeInTheDocument()
  })
})
