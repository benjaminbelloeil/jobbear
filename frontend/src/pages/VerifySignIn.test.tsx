import { screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { REMEMBER_KEY } from '../auth/googleSignIn'
import { lastSignIn } from '../auth/lastSignIn'
import { listenForSignIn } from '../auth/signInHandoff'
import { mockFetch, renderWithProviders } from '../test/utils'
import VerifySignIn from './VerifySignIn'

function renderVerify(search: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/auth/verify" element={<VerifySignIn />} />
      <Route path="/dashboard" element={<h1>Dashboard page</h1>} />
    </Routes>,
    { route: `/auth/verify${search}` },
  )
}

const TOKEN = { access_token: 'jwt-123', token_type: 'bearer' }
// Room for the handoff wait (ANSWER_WAIT_MS) before the dashboard opens.
const WAIT = { timeout: 3000 }

describe('VerifySignIn', () => {
  it('trades the link token for a session and opens the dashboard', async () => {
    const fetchMock = mockFetch({ 'POST /auth/magic-link/verify': { body: TOKEN } })
    renderVerify('?token=abc')

    // It first waits (under a second) for a /login tab to take over; none is open here.
    expect(await screen.findByRole('heading', { name: 'Dashboard page' }, WAIT)).toBeInTheDocument()
    const init = fetchMock.mock.calls[0]?.[1]
    expect(JSON.parse(String(init?.body))).toEqual({ token: 'abc' })
    // Not ticked on /login: the session ends with the browser tab.
    expect(sessionStorage.getItem('jobbear.token')).toBe('jwt-123')
    expect(localStorage.getItem('jobbear.token')).toBeNull()
  })

  it('keeps the session when "Keep me signed in" was ticked', async () => {
    localStorage.setItem(REMEMBER_KEY, '1')
    mockFetch({ 'POST /auth/magic-link/verify': { body: TOKEN } })
    renderVerify('?token=abc')

    await screen.findByRole('heading', { name: 'Dashboard page' }, WAIT)
    expect(localStorage.getItem('jobbear.token')).toBe('jwt-123')
  })

  it('remembers the address on this browser only when "Keep me signed in" was ticked', async () => {
    const me = { id: 1, email: 'me@example.com' }
    mockFetch({ 'POST /auth/magic-link/verify': { body: TOKEN }, 'GET /auth/me': { body: me } })
    const { unmount } = renderVerify('?token=abc')
    await screen.findByRole('heading', { name: 'Dashboard page' }, WAIT)
    expect(lastSignIn.get()).toEqual({ method: 'email', email: null })
    unmount()

    localStorage.setItem(REMEMBER_KEY, '1')
    renderVerify('?token=abc')
    await waitFor(() =>
      expect(lastSignIn.get()).toEqual({ method: 'email', email: 'me@example.com' }),
    )
  })

  it('says the link expired when the server refuses it', async () => {
    mockFetch({ 'POST /auth/magic-link/verify': { status: 400, body: { detail: 'bad' } } })
    renderVerify('?token=used')

    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeVisible()
    expect(screen.getByRole('link', { name: /Get a new link/ })).toHaveAttribute('href', '/login')
  })

  it('treats a missing token as a bad link without calling the API', async () => {
    const fetchMock = mockFetch({})
    renderVerify('')

    expect(await screen.findByRole('heading', { name: 'This link has expired' })).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says so when the server cannot be reached', async () => {
    mockFetch({ 'POST /auth/magic-link/verify': new TypeError('Failed to fetch') })
    renderVerify('?token=abc')

    expect(await screen.findByRole('heading', { name: 'Can’t reach JobBear' })).toBeVisible()
  })

  it('opens the app without calling the API in a demo build', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    const fetchMock = mockFetch({})
    renderVerify('?token=anything')

    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('removes the token from the address bar', async () => {
    mockFetch({ 'POST /auth/magic-link/verify': { status: 400, body: { detail: 'bad' } } })
    renderVerify('?token=secret')

    await screen.findByRole('heading', { name: 'This link has expired' })
    expect(window.location.search).not.toContain('secret')
  })

  it('says you can close this tab when the tab you asked from takes over', async () => {
    // Plays the waiting /login tab: it can read the session, so it picks up.
    const stop = listenForSignIn(() => Promise.resolve(true))
    mockFetch({ 'POST /auth/magic-link/verify': { body: TOKEN } })
    renderVerify('?token=abc')

    expect(await screen.findByRole('heading', { name: 'You’re signed in' })).toBeVisible()
    expect(screen.getByText(/You can close this one/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Continue in this tab' })).toHaveAttribute(
      'href',
      '/dashboard',
    )
    // This tab is signed in too, so "Continue in this tab" works.
    expect(sessionStorage.getItem('jobbear.token')).toBe('jwt-123')
    stop()
  })

  it('opens the app itself when the waiting tab cannot read the session', async () => {
    // "Keep me signed in" off: the session lives in this tab's sessionStorage only.
    const pickUp = vi.fn(() => Promise.resolve(false))
    const stop = listenForSignIn(pickUp)
    mockFetch({ 'POST /auth/magic-link/verify': { body: TOKEN } })
    renderVerify('?token=abc')

    expect(await screen.findByRole('heading', { name: 'Dashboard page' }, WAIT)).toBeInTheDocument()
    expect(pickUp).toHaveBeenCalledOnce()
    stop()
  })

  it('tells no other tab anything when the link is expired or used', async () => {
    const pickUp = vi.fn(() => Promise.resolve(true))
    const stop = listenForSignIn(pickUp)
    mockFetch({ 'POST /auth/magic-link/verify': { status: 400, body: { detail: 'bad' } } })
    renderVerify('?token=used')

    await screen.findByRole('heading', { name: 'This link has expired' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(pickUp).not.toHaveBeenCalled()
    stop()
  })
})
