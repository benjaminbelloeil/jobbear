import { fireEvent, screen, waitFor, within } from '@testing-library/react'

import { tokenStorage } from '../../api/client'
import { mockFetch, renderWithProviders } from '../../test/utils'
import type { EmailActivity, Preferences } from '../../types'
import EmailSettings from './EmailSettings'

const prefs: Preferences = {
  weekly_goal: 5,
  weekly_goal_chosen: true,
  time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  ghosted_after_days: 21,
  auto_update_above: 80,
  follow_up_after_days: 7,
  blocked_senders: ['old.example'],
  onboarding_completed_at: null,
}
const activity: EmailActivity = {
  days: [{ day: '2026-12-22', updated: 0, asked: 0, filed: 0, unread: 0 }],
  received: 0,
  updated: 0,
  asked: 0,
  filed: 0,
  unread: 0,
  waiting: 0,
  sureness: [],
  recent: [],
  stored: { emails: 0, applications: 0, status_changes: 0 },
}
const forwarding = (last_email_at: string | null) => ({
  body: { enabled: true, address: 'u-abc@in.jobbear.org', confirmation: null, last_email_at },
})

beforeEach(() => tokenStorage.set('t'))

describe('EmailSettings', () => {
  it('leads with the setup until email arrives', async () => {
    mockFetch({
      'GET /forwarding': forwarding(null),
      'GET /emails/activity': { body: activity },
      'GET /preferences': { body: prefs },
    })
    renderWithProviders(<EmailSettings />)
    expect(await screen.findByText('Not set up yet')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Set up forwarding' })).toBeInTheDocument()
  })

  it('blocks a sender, keeps the others, and refuses a typo', async () => {
    let stored = prefs
    const saved = vi.fn()
    mockFetch({
      'GET /forwarding': forwarding(new Date().toISOString()),
      'GET /emails/activity': { body: activity },
      'GET /preferences': () => ({ body: stored }),
      'PATCH /preferences': (body) => {
        saved(body)
        stored = { ...stored, ...(body as object) }
        return { body: stored }
      },
    })
    renderWithProviders(<EmailSettings />)
    const input = await screen.findByLabelText('Skip these senders')
    const panel = within(input.closest('section') as HTMLElement)

    fireEvent.change(input, { target: { value: 'indeed' } })
    fireEvent.click(panel.getByRole('button', { name: 'Add' }))
    expect(panel.getByRole('alert')).toHaveTextContent('isn’t an email address')
    expect(saved).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '@News.example' } })
    fireEvent.click(panel.getByRole('button', { name: 'Add' }))
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith({ blocked_senders: ['old.example', 'news.example'] }),
    )
    expect(await panel.findByRole('button', { name: 'Remove news.example' })).toBeInTheDocument()
  })

  it('opens the forwarding guide on the mailbox you press', async () => {
    mockFetch({
      'GET /forwarding': forwarding(new Date().toISOString()),
      'GET /emails/activity': { body: activity },
      'GET /preferences': { body: prefs },
      'GET /mailbox': { body: { providers: ['gmail'], provider: null, email: null } },
    })
    renderWithProviders(<EmailSettings />)
    expect(await screen.findByRole('button', { name: 'Connect Gmail' })).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Set up Outlook' }))
    expect(screen.getByRole('radio', { name: /Outlook/ })).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('radio')).toBeNull()
  })
})
