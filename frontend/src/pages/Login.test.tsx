import { fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import Login from './Login'

function renderLogin(state?: unknown) {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/dashboard" element={<h1>Dashboard page</h1>} />
        <Route path="/applications" element={<h1>Applications page</h1>} />
      </Routes>
      <LocationProbe />
    </>,
    { route: '/login', state },
  )
}

function fillAndSubmit(email = 'me@example.com', password = 'hunter2') {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('Login', () => {
  it('posts JSON to /auth/login, stores the token and goes to /dashboard', async () => {
    const fetchMock = mockFetch({
      'POST /auth/login': { body: { access_token: 'jwt-123', token_type: 'bearer' } },
    })
    renderLogin()

    fillAndSubmit()

    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
    const [, init] = fetchMock.mock.calls[0]!
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'me@example.com',
      password: 'hunter2',
    })
    expect(tokenStorage.get()).toBe('jwt-123')
    // "Keep me signed in" was not ticked: the token only lasts for this browser session.
    expect(sessionStorage.getItem('jobbear.token')).toBe('jwt-123')
    expect(localStorage.getItem('jobbear.token')).toBeNull()
  })

  it('keeps the token in localStorage when "Keep me signed in" is ticked', async () => {
    mockFetch({ 'POST /auth/login': { body: { access_token: 'jwt-123', token_type: 'bearer' } } })
    renderLogin()
    fireEvent.click(screen.getByLabelText('Keep me signed in on this device'))
    fillAndSubmit()
    await screen.findByRole('heading', { name: 'Dashboard page' })
    expect(localStorage.getItem('jobbear.token')).toBe('jwt-123')
  })

  it('returns to the page the guard bounced you from', async () => {
    mockFetch({ 'POST /auth/login': { body: { access_token: 'jwt-123', token_type: 'bearer' } } })
    renderLogin({ from: { pathname: '/applications', search: '?status=OA' } })
    fillAndSubmit()
    await screen.findByRole('heading', { name: 'Applications page' })
    expect(screen.getByTestId('location')).toHaveTextContent('/applications?status=OA')
  })

  it('ignores a "from" that points to another site', async () => {
    mockFetch({ 'POST /auth/login': { body: { access_token: 'jwt-123', token_type: 'bearer' } } })
    renderLogin({ from: { pathname: '//evil.example' } })
    fillAndSubmit()
    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/dashboard$/)
  })

  it('never sends you back to /login itself', async () => {
    mockFetch({ 'POST /auth/login': { body: { access_token: 'jwt-123', token_type: 'bearer' } } })
    renderLogin({ from: { pathname: '/login/' } })
    fillAndSubmit()
    await screen.findByRole('heading', { name: 'Dashboard page' })
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/dashboard$/)
  })

  it('shows the error on a wrong password and stays on /login', async () => {
    mockFetch({
      'POST /auth/login': { status: 401, body: { detail: 'Incorrect email or password' } },
    })
    renderLogin()

    fillAndSubmit()

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true')
    // The fields point at the message, so a screen reader reads it with them.
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Wrong email or password.')
    expect(tokenStorage.get()).toBeNull()
  })

  it('clears the error as soon as you type again', async () => {
    mockFetch({
      'POST /auth/login': { status: 401, body: { detail: 'Incorrect email or password' } },
    })
    renderLogin()
    fillAndSubmit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.')
    fireEvent.input(screen.getByLabelText('Password'), { target: { value: 'again' } })
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid')
  })

  it('flags the email when the backend rejects its format (422)', async () => {
    mockFetch({ 'POST /auth/login': { status: 422, body: { detail: [] } } })
    renderLogin()
    fillAndSubmit('me@localhost')
    expect(await screen.findByRole('alert')).toHaveTextContent('Check the email address.')
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid')
  })

  it('shows a server error on a 500', async () => {
    mockFetch({ 'POST /auth/login': { status: 500, body: { detail: 'boom' } } })
    renderLogin()
    fillAndSubmit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Server error. Try again.')
  })

  it('says so when the browser refuses to store the token', async () => {
    mockFetch({ 'POST /auth/login': { body: { access_token: 'jwt-123', token_type: 'bearer' } } })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    renderLogin()
    fillAndSubmit()
    expect(await screen.findByRole('alert')).toHaveTextContent('Allow site storage to sign in.')
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })

  it('shows a generic message when the server is unreachable', async () => {
    mockFetch({ 'POST /auth/login': new TypeError('Failed to fetch') })
    renderLogin()
    fillAndSubmit()
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
  })

  it('sends one request even if the button is pressed twice', async () => {
    let answer: (value: Response) => void = () => {}
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve
        }),
    )
    vi.stubGlobal('fetch', fetchMock)
    renderLogin()

    fillAndSubmit()
    const button = await screen.findByRole('button', { name: 'Signing in…' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(button)
    fireEvent.submit(button.closest('form')!)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    answer(new Response(JSON.stringify({ access_token: 't', token_type: 'bearer' })))
    await screen.findByRole('heading', { name: 'Dashboard page' })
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
})
