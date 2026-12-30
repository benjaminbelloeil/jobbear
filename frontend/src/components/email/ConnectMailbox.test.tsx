import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api, ApiError } from '../../api/client'
import { MAILBOX_KEY } from '../../lib/mailboxChoice'
import { makeApplication } from '../../test/fixtures'
import type { Mailbox, OutgoingEmail } from '../../types'
import EmailCompanyPanel from '../application/EmailCompanyPanel'
import MailboxPanel from './MailboxPanel'

let mailbox: Mailbox

function show(page: React.ReactNode) {
  vi.spyOn(api, 'get').mockImplementation((path) =>
    Promise.resolve(
      path === '/mailbox'
        ? mailbox
        : path === '/resumes'
          ? []
          : path === '/billing'
            ? { state: 'pass' }
            : path === '/account'
              ? { email: 'sam@x.example', name: 'Sam Lee', created_at: '2026-12-01T09:00:00Z' }
              : { address: 'ana@rd.example', source: 'SAVED', page: null, can_search: false },
    ),
  )
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/applications/1#write']}>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
}
const compose = () => show(<EmailCompanyPanel app={makeApplication({ id: 1 })} />)
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }))
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  mailbox = { providers: ['gmail', 'outlook', 'icloud', 'yahoo'], provider: null, email: null }
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

it('goes to the provider you pick', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValue(new Error('stop here'))
  show(<MailboxPanel />)
  await press('Connect Outlook')
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/mailbox/connect/start', { provider: 'outlook' }),
  )
})

it('connects iCloud with an app password, and says what that password can do', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new ApiError(400, 'wrong_password'))
  show(<MailboxPanel />)
  await press('Connect iCloud')
  expect(screen.getByText(/could also open your mailbox/)).toBeVisible()
  // What Gmail and Outlook promise isn't true for this one.
  expect(screen.queryByText(/can’t read, change or delete/)).toBeNull()
  type('iCloud address', 'sam@icloud.com')
  type('App password', 'abcd-efgh')
  const submit = () => fireEvent.submit(screen.getByLabelText('App password').closest('form')!)
  submit()
  expect(await screen.findByText(/iCloud didn’t accept that/)).toBeVisible()

  post.mockResolvedValueOnce({ ...mailbox, provider: 'icloud', email: 'sam@icloud.com' })
  submit()
  expect(await screen.findByText('sam@icloud.com')).toBeVisible()
  expect(post).toHaveBeenLastCalledWith('/mailbox/connect/password', {
    provider: 'icloud',
    email: 'sam@icloud.com',
    password: 'abcd-efgh',
  })
  expect(screen.getByText(/delete it at iCloud too/)).toBeVisible()
})

it.each([
  ['outlook', 'It’s in your Sent folder'],
  ['icloud', 'A copy is in your inbox'],
] as const)('sends from %s after you confirm', async (provider, where) => {
  localStorage.setItem(MAILBOX_KEY, provider)
  mailbox = { ...mailbox, provider, email: 'sam@mine.example' }
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  compose()
  expect(await screen.findByText('sam@mine.example')).toBeVisible()
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await press('Send')
  expect(post).not.toHaveBeenCalled()
  await press('Yes, send it')
  expect(await screen.findByText(/Sent to ana@rd\.example/)).toBeVisible()
  expect(screen.getByText(new RegExp(where))).toBeVisible()
  expect((post.mock.calls[0]?.[1] as OutgoingEmail).to).toBe('ana@rd.example')
})

it('says which mailbox a new one replaces, and keeps the draft', async () => {
  localStorage.setItem(MAILBOX_KEY, 'outlook')
  mailbox = { ...mailbox, provider: 'gmail', email: 'sam@gmail.example' }
  compose()
  expect(await screen.findByRole('button', { name: 'Connect Outlook' })).toBeVisible()
  expect(screen.getByText(/This replaces sam@gmail\.example/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  expect(screen.getByRole('link', { name: /Open in Outlook/ })).toBeVisible()
})

it('offers Yahoo only where it can be sent from', async () => {
  compose()
  expect(await screen.findByRole('button', { name: /Yahoo/ })).toBeVisible()
  cleanup()
  mailbox = { providers: ['gmail', 'outlook'], provider: null, email: null }
  compose()
  expect(await screen.findByRole('button', { name: /Outlook\s*Connect it/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: /Yahoo/ })).toBeNull()
  expect(screen.getByRole('button', { name: /iCloud\s*Opens your Mail app/ })).toBeVisible()
})
