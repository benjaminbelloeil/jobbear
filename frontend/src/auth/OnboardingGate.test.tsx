import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import { api } from '../api/client'
import LoadingScreen from '../components/LoadingScreen'
import { makeQueryClient } from '../test/utils'
import OnboardingGate from './OnboardingGate'

it('doesn’t cover the app with the loading screen when you come back to the dashboard', () => {
  vi.useFakeTimers()
  vi.spyOn(api, 'get').mockReturnValue(new Promise(() => {}))
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <MemoryRouter initialEntries={['/applications']}>
        <Routes>
          <Route path="/applications" element={<Link to="/dashboard">Dashboard</Link>} />
          <Route path="/dashboard" element={<OnboardingGate>Your numbers</OnboardingGate>} />
        </Routes>
        <LoadingScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const covered = () => screen.queryByRole('status', { name: 'Loading JobBear' })
  const wait = () => {
    for (let step = 0; step < 4; step += 1) {
      act(() => vi.advanceTimersByTime(1500))
    }
  }
  wait()
  expect(covered()).toBeNull()

  fireEvent.click(screen.getByRole('link', { name: 'Dashboard' }))
  wait()
  expect(covered()).toBeNull()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
