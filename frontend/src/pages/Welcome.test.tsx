import { fireEvent, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import OnboardingGate from '../auth/OnboardingGate'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import type { OnboardingItem, OnboardingStatus, Preferences } from '../types'
import Welcome from './Welcome'

const item = (id: OnboardingItem['id'], done: boolean, detail = `${id} detail`) => ({
  id,
  label: `${id} label`,
  done,
  detail,
})

function onboarding(done: Partial<Record<OnboardingItem['id'], boolean>>, completed = false) {
  const body: OnboardingStatus = {
    completed_at: completed ? '2026-12-16T12:00:00Z' : null,
    items: [
      item('email', done.email ?? false),
      item('ai', done.ai ?? false),
      item('applications', done.applications ?? false),
      item('goal', done.goal ?? false),
    ],
  }
  return { body }
}

const prefs: { body: Preferences } = {
  body: { weekly_goal: 35, weekly_goal_chosen: false, onboarding_completed_at: null },
}

function renderWelcome() {
  // The dashboard sits behind the real gate, as in App.tsx, so a stale cached
  // "not finished" after Finish setup would show up as a bounce back to /welcome.
  return renderWithProviders(
    <Routes>
      <Route path="/welcome" element={<Welcome />} />
      <Route
        path="/dashboard"
        element={
          <OnboardingGate>
            <LocationProbe />
          </OnboardingGate>
        }
      />
    </Routes>,
    { route: '/welcome' },
  )
}

describe('Welcome', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('shows each step with its state in words and offers to skip while steps are left', async () => {
    mockFetch({
      'GET /onboarding': onboarding({ ai: true }),
      'GET /preferences': prefs,
    })
    renderWelcome()

    expect(await screen.findByRole('heading', { name: 'ai label (done)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'email label (to do)' })).toBeInTheDocument()
    expect(screen.getByText(/3 steps left/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument()
  })

  it('finishing saves it on the server and goes to the dashboard', async () => {
    // Like the server: "finished" once the PATCH has landed.
    let finished = false
    const fetchMock = mockFetch({
      'GET /onboarding': () =>
        onboarding({ email: true, ai: true, applications: true, goal: true }, finished),
      'GET /preferences': prefs,
      'PATCH /preferences': () => {
        finished = true
        return { body: { ...prefs.body, onboarding_completed_at: '2026-12-16T12:00:00Z' } }
      },
    })
    renderWelcome()

    fireEvent.click(await screen.findByRole('button', { name: 'Finish setup' }))

    expect(await screen.findByTestId('location')).toHaveTextContent('/dashboard')
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ onboarding_completed: true })
  })

  it('saves the weekly goal and rejects out-of-range values', async () => {
    const fetchMock = mockFetch({
      'GET /onboarding': onboarding({}),
      'GET /preferences': prefs,
      'PATCH /preferences': prefs,
    })
    renderWelcome()

    const input = await screen.findByLabelText('Applications a week')
    fireEvent.change(input, { target: { value: '0' } })
    expect(screen.getByText('Pick a whole number from 1 to 200.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '20' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }))

    await screen.findByRole('button', { name: 'Save goal' })
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ weekly_goal: 20 })
  })
})

describe('OnboardingGate', () => {
  beforeEach(() => tokenStorage.set('t'))

  function renderGate() {
    return renderWithProviders(
      <Routes>
        <Route
          path="/dashboard"
          element={
            <OnboardingGate>
              <p>dashboard</p>
            </OnboardingGate>
          }
        />
        <Route path="/welcome" element={<LocationProbe />} />
      </Routes>,
      { route: '/dashboard' },
    )
  }

  it('sends someone who has not finished setup to /welcome', async () => {
    mockFetch({ 'GET /onboarding': onboarding({}) })
    renderGate()
    expect(await screen.findByTestId('location')).toHaveTextContent('/welcome')
  })

  it('lets a set-up user through', async () => {
    mockFetch({ 'GET /onboarding': onboarding({}, true) })
    renderGate()
    expect(await screen.findByText('dashboard')).toBeInTheDocument()
  })

  it('never locks you out when the check itself fails', async () => {
    mockFetch({ 'GET /onboarding': { status: 500, body: { detail: 'boom' } } })
    renderGate()
    expect(await screen.findByText('dashboard')).toBeInTheDocument()
  })
})
