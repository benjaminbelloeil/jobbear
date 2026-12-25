import { fireEvent, screen, within } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { mockFetch, renderWithProviders } from '../../test/utils'
import type { StatusCheck, SystemStatus } from '../../types'
import Settings from '../Settings'

const check = (c: Partial<StatusCheck> & Pick<StatusCheck, 'id' | 'state'>): StatusCheck => ({
  label: c.id,
  message: `${c.id} message`,
  fix: null,
  ...c,
})

function status(checks: StatusCheck[]): { body: SystemStatus } {
  return { body: { checked_at: new Date().toISOString(), checks } }
}

describe('Settings › Status', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('lists every check with its state as a word, and the fix when broken', async () => {
    mockFetch({
      'GET /system/status': status([
        check({ id: 'database', label: 'Database', state: 'ok', message: 'Connected.' }),
        check({
          id: 'email',
          label: 'Email connection',
          state: 'error',
          message: 'Gmail is turned on, but its login is missing or expired.',
          fix: 'Sign in again.',
        }),
        check({ id: 'scheduler', label: 'Automatic sync', state: 'off' }),
      ]),
    })

    renderWithProviders(<Settings />, { route: '/settings?tab=status' })

    expect(await screen.findByRole('heading', { name: '1 thing is broken' })).toBeInTheDocument()
    const email = screen.getByRole('heading', { name: 'Email connection' }).closest('li')!
    expect(within(email).getByText('Broken')).toBeInTheDocument()
    expect(within(email).getByText('Sign in again.')).toBeInTheDocument()
    expect(screen.getByText('Off')).toBeInTheDocument()
  })

  it('keeps its buttons working in a real build (outside the read-only settings)', async () => {
    mockFetch({ 'GET /system/status': status([check({ id: 'database', state: 'ok' })]) })

    renderWithProviders(<Settings />, { route: '/settings?tab=status' })

    expect(await screen.findByRole('button', { name: 'Test AI' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.queryByRole('group', { name: /Read-only/ })).not.toBeInTheDocument()
  })

  it('shows the AI test result in the AI row', async () => {
    mockFetch({
      'GET /system/status': status([
        check({ id: 'ai', label: 'AI model', state: 'ok', message: 'Ready to sort your email.' }),
      ]),
      'POST /system/ai-test': {
        body: check({
          id: 'ai',
          label: 'AI model',
          state: 'error',
          message: 'The test call failed (ClientError).',
          fix: 'Check the API key in .env.',
        }),
      },
    })
    renderWithProviders(<Settings />, { route: '/settings?tab=status' })

    fireEvent.click(await screen.findByRole('button', { name: 'Test AI' }))

    expect(await screen.findByText('The test call failed (ClientError).')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '1 thing is broken' })).toBeInTheDocument()
  })

  it('says everything works when it does', async () => {
    mockFetch({ 'GET /system/status': status([check({ id: 'database', state: 'ok' })]) })
    renderWithProviders(<Settings />, { route: '/settings?tab=status' })
    expect(
      await screen.findByRole('heading', { name: 'Everything is working' }),
    ).toBeInTheDocument()
  })
})

describe('Settings › Status › Check again', () => {
  beforeEach(() => tokenStorage.set('t'))

  it('replaces an earlier AI test result with the fresh check', async () => {
    mockFetch({
      'GET /system/status': status([
        check({ id: 'ai', label: 'AI model', state: 'ok', message: 'Ready to sort your email.' }),
      ]),
      'POST /system/ai-test': {
        body: check({ id: 'ai', label: 'AI model', state: 'ok', message: 'Test call worked.' }),
      },
    })
    renderWithProviders(<Settings />, { route: '/settings?tab=status' })

    fireEvent.click(await screen.findByRole('button', { name: 'Test AI' }))
    expect(await screen.findAllByText('Test call worked.')).not.toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))

    expect(await screen.findByText('Ready to sort your email.')).toBeInTheDocument()
  })
})
