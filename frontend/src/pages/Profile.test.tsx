import { fireEvent, screen, waitFor } from '@testing-library/react'

import { tokenStorage } from '../api/client'
import { mockFetch, renderWithProviders } from '../test/utils'
import type { Account } from '../types'
import Profile from './Profile'

const account: Account = {
  email: 'alex@example.com',
  name: null,
  created_at: '2026-12-17T09:00:00Z',
}
const summary = {
  total: 12,
  by_status: {},
  response_rate: 0.25,
  oa_rate: 0,
  interview_rate: 0.083,
  avg_days_to_first_response: null,
}
const routes = { 'GET /account': { body: account }, 'GET /stats/summary': { body: summary } }

beforeEach(() => {
  tokenStorage.set('t')
})

describe('Profile', () => {
  it('shows the real account and numbers, never the sample person', async () => {
    mockFetch(routes)
    renderWithProviders(<Profile />)
    expect((await screen.findAllByText('alex@example.com')).length).toBeGreaterThan(0)
    expect(await screen.findByText('12')).toBeInTheDocument()
    expect(screen.getByText('25%')).toBeInTheDocument()
    expect(screen.getByText('8%')).toBeInTheDocument()
    expect(screen.queryByText('Sam Keller')).not.toBeInTheDocument()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('saves a name', async () => {
    const saved = vi.fn()
    mockFetch({
      ...routes,
      'PATCH /account': (body) => {
        saved(body)
        return { body: { ...account, name: 'Alex Kim' } }
      },
    })
    renderWithProviders(<Profile />)
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: ' Alex Kim ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Alex Kim')).toBeInTheDocument()
    expect(saved).toHaveBeenCalledWith({ name: 'Alex Kim' })
  })

  it('deletes only after the email is typed, then signs out on the landing page', async () => {
    const deleted = vi.fn()
    const leave = vi.fn()
    vi.stubGlobal('location', { ...window.location, replace: leave })
    mockFetch({
      ...routes,
      'POST /account/delete': (body) => {
        deleted(body)
        return { status: 204 }
      },
    })
    renderWithProviders(<Profile />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete my account' }))
    const confirm = screen.getByRole('button', { name: 'Delete everything' })
    fireEvent.click(confirm)
    fireEvent.change(screen.getByLabelText(/to confirm/), { target: { value: 'wrong@x.com' } })
    fireEvent.click(confirm)
    expect(deleted).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText(/to confirm/), {
      target: { value: 'Alex@example.com' },
    })
    fireEvent.click(confirm)
    await waitFor(() => expect(tokenStorage.get()).toBeNull())
    expect(deleted).toHaveBeenCalledWith({ confirm_email: 'alex@example.com' })
    expect(leave).toHaveBeenCalledWith('/')
  })
})
