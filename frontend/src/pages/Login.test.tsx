import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import { REMEMBER_KEY } from '../auth/googleSignIn'
import { LAST_SIGN_IN_KEY } from '../auth/lastSignIn'
import { rememberSignupSource } from '../auth/signupSource'
import { announceSignIn } from '../auth/signInHandoff'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import Login from './Login'

function renderLogin(state?: unknown, route = '/login') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<h1>Dashboard page</h1>} />
        <Route path="/applications" element={<h1>Applications page</h1>} />
      </Routes>
      <LocationProbe />
    </>,
    { route, state },
  )
}

function fillAndSubmit(email = 'me@example.com') {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))
}

/** The POST that asks for a link; the page also asks which sign-in methods there are. */
const linkRequest = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/magic-link'))?.[1]

const SENT = { status: 202, body: { sent: true, delivery: 'email' } }

describe('Login', () => {
  it('offers Google only when the server has a Google client', async () => {
    mockFetch({ 'GET /auth/methods': { body: { google: true } } })
    const { unmount } = renderLogin()
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeVisible()
    unmount()

    const fetchMock = mockFetch({ 'GET /auth/methods': { body: { google: false } } })
    renderLogin()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()
  })

  describe('on a browser that signed in before', () => {
    const remember = (method: string, email: string | null) => {
      localStorage.setItem(LAST_SIGN_IN_KEY, JSON.stringify({ method, email }))
      localStorage.setItem(REMEMBER_KEY, '1')
    }

    it('fills in the email, so one click sends the link', async () => {
      remember('email', 'me@example.com')
      const fetchMock = mockFetch({ 'POST /auth/magic-link': SENT })
      renderLogin()

      expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
      expect(screen.getByRole('checkbox')).toBeChecked()
      fireEvent.click(screen.getByRole('button', { name: /Email me a sign-in link.*Last used/ }))

      await screen.findByRole('heading', { name: 'Check your email' })
      expect(JSON.parse(String(linkRequest(fetchMock)?.body))).toEqual({ email: 'me@example.com' })
    })

    it('puts Google first when that was the last way in', async () => {
      remember('google', 'me@example.com')
      mockFetch({ 'GET /auth/methods': { body: { google: true } } })
      renderLogin()

      const google = screen.getByRole('button', { name: /Continue with Google.*Last used/ })
      const email = screen.getByLabelText('Email')
      expect(google.compareDocumentPosition(email)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    })

    it('forgets the address with "Not you?"', () => {
      remember('email', 'me@example.com')
      mockFetch({})
      renderLogin()
      fireEvent.click(screen.getByRole('button', { name: 'Not you?' }))

      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible()
      expect(screen.getByLabelText('Email')).toHaveValue('')
      expect(screen.getByRole('checkbox')).not.toBeChecked()
      expect(localStorage.getItem(LAST_SIGN_IN_KEY)).toBeNull()
    })

    it('names no one when only the method was kept', () => {
      remember('email', null)
      mockFetch({})
      renderLogin()
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Not you?' })).toBeNull()
    })

    it('ignores a damaged note', () => {
      localStorage.setItem(LAST_SIGN_IN_KEY, '{oops')
      mockFetch({})
      renderLogin()
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    })
  })

  it('says so when Google sign-in can’t start', async () => {
    mockFetch({
      'GET /auth/methods': { body: { google: true } },
      'POST /auth/google/start': new TypeError('Failed to fetch'),
    })
    renderLogin()
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
  })

  it('posts the trimmed email to /auth/magic-link and says to check your email', async () => {
    const fetchMock = mockFetch({ 'POST /auth/magic-link': SENT })
    renderLogin()

    fillAndSubmit('  me@example.com  ')

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
    expect(screen.getByText('me@example.com')).toBeInTheDocument()
    const init = linkRequest(fetchMock)
    expect(JSON.parse(String(init?.body))).toEqual({ email: 'me@example.com' })
    // No token yet: you only get one by opening the link.
    expect(tokenStorage.get()).toBeNull()
  })

  it('sends the tag of the link they came from', async () => {
    rememberSignupSource('?from=reddit')
    const fetchMock = mockFetch({ 'POST /auth/magic-link': SENT })
    renderLogin()
    fillAndSubmit('me@example.com')
    await screen.findByRole('heading', { name: 'Check your email' })
    expect(JSON.parse(String(linkRequest(fetchMock)?.body))).toEqual({
      email: 'me@example.com',
      source: 'reddit',
    })
    sessionStorage.clear()
  })

  it('greets someone starting a trial, with the same request behind it', async () => {
    const fetchMock = mockFetch({ 'POST /auth/magic-link': SENT })
    renderLogin(undefined, '/login?new')

    expect(screen.getByRole('heading', { name: 'Start free' })).toBeInTheDocument()
    expect(screen.getByText('Free to track by hand. No card needed.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Email me a link to start' }))

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
    expect(JSON.parse(String(linkRequest(fetchMock)?.body))).toEqual({
      email: 'new@example.com',
    })
  })

  it('switches between signing in and signing up', () => {
    mockFetch({})
    renderLogin()
    fireEvent.click(screen.getByRole('link', { name: 'Sign up' }))
    expect(screen.getByRole('heading', { name: 'Start free' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Sign in' }))
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('remembers "Keep me signed in" for the verify page', async () => {
    mockFetch({ 'POST /auth/magic-link': SENT })
    renderLogin()

    fireEvent.click(screen.getByRole('checkbox'))
    fillAndSubmit()

    await screen.findByRole('heading', { name: 'Check your email' })
    expect(localStorage.getItem(REMEMBER_KEY)).toBe('1')
  })

  it('points to the server log when this JobBear does not send email', async () => {
    mockFetch({ 'POST /auth/magic-link': { status: 202, body: { sent: true, delivery: 'log' } } })
    renderLogin()

    fillAndSubmit()

    expect(await screen.findByText(/the link is in the server's log/)).toBeInTheDocument()
  })

  it('clears an earlier error once a link is sent', async () => {
    let fail = true
    mockFetch({
      'POST /auth/magic-link': () => (fail ? new TypeError('Failed to fetch') : SENT),
    })
    renderLogin()

    fillAndSubmit()
    expect((await screen.findAllByText("Can't reach the server.")).length).toBeGreaterThan(0)

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }))

    await screen.findByRole('heading', { name: 'Check your email' })
    expect(screen.queryByText("Can't reach the server.")).toBeNull()
  })

  it('flags the email when the backend rejects its format (422)', async () => {
    mockFetch({ 'POST /auth/magic-link': { status: 422, body: { detail: [] } } })
    renderLogin()

    fillAndSubmit('a@b')

    await waitFor(() =>
      expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true'),
    )
    expect(screen.getAllByText('Check the email address.').length).toBeGreaterThan(0)
  })

  it('shows a server error on a 500', async () => {
    mockFetch({ 'POST /auth/magic-link': { status: 500, body: { detail: 'boom' } } })
    renderLogin()

    fillAndSubmit()

    expect((await screen.findAllByText('Server error. Try again.')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('heading', { name: 'Check your email' })).toBeNull()
  })

  it('clears the error as soon as you type again', async () => {
    mockFetch({ 'POST /auth/magic-link': { status: 500, body: { detail: 'boom' } } })
    renderLogin()

    fillAndSubmit()
    await screen.findAllByText('Server error. Try again.')
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'me@example.co' } })

    expect(screen.queryByText('Server error. Try again.')).toBeNull()
  })

  it('sends one request even if the button is pressed twice', async () => {
    let answer: (response: Response) => void = () => {}
    let linkRequests = 0
    vi.stubGlobal('fetch', (url: string | URL) => {
      if (!String(url).endsWith('/auth/magic-link')) return Promise.reject(new Error('Not here'))
      linkRequests += 1
      return new Promise<Response>((resolve) => {
        answer = resolve
      })
    })
    renderLogin()

    fillAndSubmit()
    const button = await screen.findByRole('button', { name: 'Sending…' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(button)
    fireEvent.submit(button.closest('form')!)

    expect(linkRequests).toBe(1)
    answer(new Response(JSON.stringify({ sent: true, delivery: 'email' }), { status: 202 }))
    await screen.findByRole('heading', { name: 'Check your email' })
  })

  it('skips the API in a demo build', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    const fetchMock = mockFetch({})
    renderLogin()
    fillAndSubmit()
    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends an already signed-in user straight on', async () => {
    tokenStorage.set('still-valid')
    renderLogin()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'))
  })

  it('returns a signed-in user to the page the guard bounced them from', async () => {
    tokenStorage.set('still-valid')
    renderLogin({ from: { pathname: '/applications', search: '', hash: '' } })
    expect(await screen.findByRole('heading', { name: 'Applications page' })).toBeInTheDocument()
  })

  it('ignores a "from" that points to another site', async () => {
    tokenStorage.set('still-valid')
    renderLogin({ from: { pathname: '//evil.example', search: '', hash: '' } })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'))
  })

  describe('when the email link signs in in another tab', () => {
    it('goes into the app when it can read the session', async () => {
      mockFetch({ 'POST /auth/magic-link': SENT })
      renderLogin()
      fillAndSubmit()
      await screen.findByRole('heading', { name: 'Check your email' })

      // Plays the new tab: "Keep me signed in" was on, so the session is in localStorage,
      // which both tabs share. A real browser fires `storage` in this tab; jsdom doesn't.
      localStorage.setItem('jobbear.token', 'jwt-from-other-tab')
      window.dispatchEvent(new StorageEvent('storage', { key: 'jobbear.token' }))

      expect(await announceSignIn(1000)).toBe(true)
      expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
    })

    it('says where you are signed in when it cannot read the session', async () => {
      mockFetch({ 'POST /auth/magic-link': SENT })
      renderLogin()
      fillAndSubmit()
      await screen.findByRole('heading', { name: 'Check your email' })

      // "Keep me signed in" off: the session is in the other tab's sessionStorage.
      expect(await announceSignIn(1000)).toBe(false)
      expect(await screen.findByRole('heading', { name: 'You’re signed in' })).toBeVisible()
      expect(screen.getByText(/You can close this one/)).toBeVisible()

      fireEvent.click(screen.getByRole('button', { name: 'Sign in here too' }))
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    })

    it('ignores announcements in a demo build', async () => {
      vi.stubEnv('VITE_DEMO', 'true')
      renderLogin()
      expect(await announceSignIn(100)).toBe(false)
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    })
  })
})
