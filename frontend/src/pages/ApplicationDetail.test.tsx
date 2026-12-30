import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { makeApplication } from '../test/fixtures'
import { LocationProbe, mockFetch, renderWithProviders } from '../test/utils'
import ApplicationDetail from './ApplicationDetail'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(remove: () => { status: number; body?: unknown }) {
  const fetchMock = mockFetch({
    'GET /applications/1': { body: makeApplication() },
    'GET /applications/1/events': { body: [] },
    'GET /applications/1/links': { body: [] },
    'GET /resumes': { body: [] },
    'DELETE /applications/1': remove,
  })
  renderWithProviders(
    <>
      <Routes>
        <Route path="/applications" element={<p>The list</p>} />
        <Route path="/applications/:id" element={<ApplicationDetail />} />
      </Routes>
      <LocationProbe />
    </>,
    { route: '/applications/1' },
  )
  const count = (method: string) =>
    fetchMock.mock.calls.filter(
      ([url, init]) =>
        new URL(String(url)).pathname === '/applications/1' && (init?.method ?? 'GET') === method,
    ).length
  return { count }
}

describe('Deleting an application', () => {
  it('asks first, then deletes it and goes back to the list', async () => {
    const { count } = open(() => ({ status: 204 }))
    const deleteButton = await screen.findByRole('button', { name: 'Delete application' })
    // Folded away: on the page, but nobody can reach it.
    expect(screen.queryByRole('button', { name: 'Yes, delete it' })).toBeNull()
    fireEvent.click(deleteButton)
    expect(screen.getByRole('group', { name: /^Delete / })).toBeInTheDocument()
    expect(count('DELETE')).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))
    expect(await screen.findByText('The list')).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/applications')
    expect(count('DELETE')).toBe(1)
    // It is never asked for again: that would flash "not found" on the way out.
    expect(count('GET')).toBe(1)
  })

  it('starts on the safe answer, and keeping it changes nothing', async () => {
    const { count } = open(() => ({ status: 204 }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete application' }))
    const keep = screen.getByRole('button', { name: 'Keep it' })
    expect(keep).toHaveFocus()
    fireEvent.click(keep)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Delete application' })).toHaveFocus(),
    )
    expect(count('DELETE')).toBe(0)
  })

  it('goes back to the list when it was already deleted in another tab', async () => {
    open(() => ({ status: 404, body: { detail: 'Application not found.' } }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete application' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))
    expect(await screen.findByText('The list')).toBeInTheDocument()
  })

  it('stays on the page and says so when it fails', async () => {
    open(() => ({ status: 500, body: { detail: 'Internal Server Error' } }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete application' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }))
    await waitFor(() =>
      expect(screen.getAllByRole('alert').some((alert) => alert.textContent?.trim())).toBe(true),
    )
    expect(screen.getByTestId('location')).toHaveTextContent('/applications/1')
    expect(screen.getByRole('button', { name: 'Yes, delete it' })).toBeInTheDocument()
  })
})
