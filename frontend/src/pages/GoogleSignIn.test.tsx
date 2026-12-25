import { screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { leaveForGoogle, REMEMBER_KEY, withAccount } from '../auth/googleSignIn'
import { lastSignIn } from '../auth/lastSignIn'
import { rememberSignupSource } from '../auth/signupSource'
import { mockFetch, renderWithProviders } from '../test/utils'
import GoogleSignIn from './GoogleSignIn'

const FINISH = 'POST /auth/google/finish'
const TOKEN = { access_token: 'jwt-123', token_type: 'bearer' }

function comeBack(search: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/auth/google" element={<GoogleSignIn />} />
      <Route path="/dashboard" element={<h1>Dashboard page</h1>} />
    </Routes>,
    { route: `/auth/google${search}` },
  )
}

describe('GoogleSignIn', () => {
  beforeEach(() => {
    leaveForGoogle({ url: 'https://accounts.google.com/x', flow: 'signed-note' }, () => {})
  })

  it('trades the code for a session, with the note this browser kept', async () => {
    localStorage.setItem(REMEMBER_KEY, '1')
    const fetchMock = mockFetch({ [FINISH]: { body: TOKEN } })
    comeBack('?code=abc&state=xyz')

    expect(await screen.findByRole('heading', { name: 'Dashboard page' })).toBeVisible()
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      code: 'abc',
      state: 'xyz',
      flow: 'signed-note',
    })
    expect(localStorage.getItem('jobbear.token')).toBe('jwt-123')
    expect(lastSignIn.get()?.method).toBe('google')
    expect(sessionStorage.getItem('jobbear.google-flow')).toBeNull()
  })

  it('sends the tag of the link they came from', async () => {
    rememberSignupSource('?from=reddit')
    const fetchMock = mockFetch({ [FINISH]: { body: TOKEN } })
    comeBack('?code=abc&state=xyz')
    await screen.findByRole('heading', { name: 'Dashboard page' })
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      source: 'reddit',
    })
    sessionStorage.clear()
  })

  it('opens Google on the remembered account, without the account list', () => {
    const url = new URL(
      withAccount(
        'https://accounts.google.com/x?state=s&prompt=select_account',
        'me+a@example.com',
      ),
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      state: 's',
      login_hint: 'me+a@example.com',
    })
  })

  it('says so when you cancel on Google’s page', async () => {
    const fetchMock = mockFetch({})
    comeBack('?error=access_denied&state=xyz')

    expect(await screen.findByRole('heading', { name: 'You didn’t sign in' })).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [400, 'expired', 'That took too long'],
    [403, 'no_account', 'There’s no account for this email'],
    [403, 'unverified', 'Google hasn’t confirmed your email'],
    [409, 'linked', 'This account uses another Google account'],
    [500, 'Internal Server Error', 'Google sign-in didn’t work'],
  ])('explains a %i "%s"', async (status, detail, title) => {
    mockFetch({ [FINISH]: { status, body: { detail } } })
    comeBack('?code=abc&state=xyz')

    expect(await screen.findByRole('heading', { name: title })).toBeVisible()
    expect(screen.getByRole('link', { name: /Back to sign in/ })).toHaveAttribute('href', '/login')
    await waitFor(() => expect(localStorage.getItem('jobbear.token')).toBeNull())
  })
})
