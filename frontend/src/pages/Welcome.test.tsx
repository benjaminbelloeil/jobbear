import { fireEvent, screen, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'

import { tokenStorage } from '../api/client'
import OnboardingGate from '../auth/OnboardingGate'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import type { OnboardingItem, OnboardingStatus, Preferences } from '../types'
import Welcome from './Welcome'

const item = (
  id: OnboardingItem['id'],
  done: boolean,
  detail = `${id} detail`,
  action: OnboardingItem['action'] = null,
) => ({ id, label: `${id} label`, done, detail, action })

function onboarding(
  done: Partial<Record<OnboardingItem['id'], boolean>>,
  completed = false,
  emailAction: OnboardingItem['action'] = 'forwarding',
) {
  const body: OnboardingStatus = {
    completed_at: completed ? '2026-12-16T12:00:00Z' : null,
    items: [
      item('email', done.email ?? false, 'email detail', emailAction),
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

function renderWelcome(route = '/welcome') {
  // The dashboard sits behind the real gate, as in App.tsx, so a stale cached
  // "not finished" after finishing would show up as a bounce back to /welcome.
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
    { route },
  )
}

describe('Welcome', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('starts on a hello screen and walks one step per screen', async () => {
    mockFetch({ 'GET /onboarding': onboarding({ ai: true }), 'GET /preferences': prefs })
    renderWelcome()

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Let’s get JobBear ready' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Let’s start/ }))

    // Email isn't done: its state is in words, and Next offers to skip it.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bring in your job emails' }),
    ).toBeInTheDocument()
    expect(screen.getByText('email detail')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Skip for now/ }))

    // AI is done: plain Next.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Let the AI sort them' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Next/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Back/ }))
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bring in your job emails' }),
    ).toBeInTheDocument()
  })

  it('the rail marks the current step and says which are done', async () => {
    mockFetch({ 'GET /onboarding': onboarding({ ai: true }), 'GET /preferences': prefs })
    renderWelcome('/welcome?step=ai')

    const rail = await screen.findByRole('navigation', { name: 'Setup steps' })
    const current = within(rail).getByRole('button', { current: 'step' })
    expect(current).toHaveTextContent('AI')
    expect(current).toHaveTextContent('Done')
    expect(within(rail).getByRole('button', { name: /Email/ })).toHaveTextContent('To do')
  })

  it('offers only the way in that works: forwarding when the server has addresses', async () => {
    mockFetch({ 'GET /onboarding': onboarding({}, false, 'forwarding'), 'GET /preferences': prefs })
    renderWelcome('/welcome?step=email')

    const link = await screen.findByRole('link', { name: /Set up forwarding/ })
    expect(link).toHaveAttribute('href', '/settings?tab=email')
    expect(screen.queryByRole('button', { name: /Sync now/ })).not.toBeInTheDocument()
  })

  it('points to connecting Gmail when no email can arrive yet', async () => {
    mockFetch({ 'GET /onboarding': onboarding({}, false, 'connect'), 'GET /preferences': prefs })
    renderWelcome('/welcome?step=email')

    expect(await screen.findByRole('link', { name: /How to connect Gmail/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Set up forwarding/ })).not.toBeInTheDocument()
  })

  it('the recap lists what is left and links back to it', async () => {
    mockFetch({
      'GET /onboarding': onboarding({ ai: true, applications: true, goal: true }),
      'GET /preferences': prefs,
    })
    renderWelcome('/welcome?step=ready')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Nearly there' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Go back to Email' }))
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bring in your job emails' }),
    ).toBeInTheDocument()
  })

  it('opening the dashboard saves it on the server and goes there', async () => {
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
    renderWelcome('/welcome?step=ready')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'You’re ready' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Open my dashboard/ }))

    expect(await screen.findByTestId('location')).toHaveTextContent('/dashboard')
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ onboarding_completed: true })
  })

  it('saves the weekly goal and rejects out-of-range values', async () => {
    const fetchMock = mockFetch({
      'GET /onboarding': onboarding({}),
      'GET /preferences': prefs,
      // Like the server: the saved goal comes back, which used to remount the form.
      'PATCH /preferences': () => ({ body: { ...prefs.body, weekly_goal: 20 } }),
    })
    renderWelcome('/welcome?step=goal')

    const input = await screen.findByLabelText('Applications a week')
    fireEvent.change(input, { target: { value: '0' } })
    expect(screen.getByText('Pick a whole number from 1 to 200.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '20' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }))

    await screen.findByText('Saved: 20 a week.')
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
