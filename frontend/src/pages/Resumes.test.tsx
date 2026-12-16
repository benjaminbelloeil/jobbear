import { screen } from '@testing-library/react'

import { renderWithProviders } from '../test/utils'
import Resumes from './Resumes'

describe('Resumes', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('shows "coming soon", not sample numbers, in a real build', () => {
    vi.stubEnv('VITE_DEMO', 'false')
    renderWithProviders(<Resumes />, { route: '/resumes' })

    expect(screen.getByText('Resume versions are on the way')).toBeInTheDocument()
    // The sample versions must never show up as if they were the user's own.
    expect(screen.queryByText('Backend v3')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /upload a version/i })).not.toBeInTheDocument()
  })

  it('keeps the sample versions in the demo', () => {
    vi.stubEnv('VITE_DEMO', 'true')
    renderWithProviders(<Resumes />, { route: '/resumes' })

    expect(screen.getAllByText('Backend v3').length).toBeGreaterThan(0)
    expect(screen.queryByText('Resume versions are on the way')).not.toBeInTheDocument()
  })
})
