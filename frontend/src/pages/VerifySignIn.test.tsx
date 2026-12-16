import { screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { mockFetch, renderWithProviders } from '../test/utils'
import { REMEMBER_KEY } from './Login'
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

describe('VerifySignIn', () => {
  it('trades the link token for a session and opens the dashboard', async () => {
    const fetchMock = mockFetch({ 'POST /auth/magic-link/verify': { body: TOKEN } })
    renderVerify('?token=abc')

    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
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

    await screen.findByRole('heading', { name: 'Dashboard page' })
    expect(localStorage.getItem('jobbear.token')).toBe('jwt-123')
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
})
