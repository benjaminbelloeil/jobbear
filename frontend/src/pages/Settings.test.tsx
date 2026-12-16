import { screen } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import Settings from './Settings'

describe('Settings', () => {
  it('is read-only in a real build, with a note saying where settings live', async () => {
    tokenStorage.set('t')
    mockFetch({})
    renderWithProviders(<Settings />, { route: '/settings?tab=goals' })
    expect(screen.getByText('Editing settings here is coming soon.')).toBeInTheDocument()
    expect(await screen.findByRole('group', { name: /Read-only/ })).toBeDisabled()
  })

  it('stays clickable in the demo', async () => {
    vi.stubEnv('VITE_DEMO', 'true')
    renderWithProviders(<Settings />, { route: '/settings?tab=goals' })
    expect(screen.queryByText('Editing settings here is coming soon.')).not.toBeInTheDocument()
    expect(await screen.findByRole('group', { name: 'Settings' })).not.toBeDisabled()
  })
})
