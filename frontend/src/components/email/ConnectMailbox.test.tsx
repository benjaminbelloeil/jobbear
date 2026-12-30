import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api, ApiError } from '../../api/client'
import { MAILBOX_KEY } from '../../lib/mailboxChoice'
import { makeApplication } from '../../test/fixtures'
import type { Mailbox, MailProvider, OutgoingEmail } from '../../types'
import EmailCompanyPanel from '../application/EmailCompanyPanel'
import MailboxPanel from './MailboxPanel'

let mailbox: Mailbox
let client: QueryClient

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
              : { address: 'ana@rd.example', source: 'SAVED', page: null },
    ),
  )
  client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/applications/1#write']}>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
}
/** The mailbox answer with these connected, numbered from 1. */
const connected = (...rows: [MailProvider, string][]): Mailbox => ({
  ...mailbox,
  mailboxes: rows.map(([provider, email], i) => ({ id: i + 1, provider, email })),
})
const compose = () => show(<EmailCompanyPanel app={makeApplication({ id: 1 })} />)
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }))
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  mailbox = { providers: ['gmail', 'outlook', 'icloud', 'yahoo'], mailboxes: [] }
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
  type('iCloud address', 'sam@icloud.com')
  type('App password', 'abcd-efgh')
  const submit = () => fireEvent.submit(screen.getByLabelText('App password').closest('form')!)
  submit()
  expect(await screen.findByText(/iCloud didn’t accept that/)).toBeVisible()

  post.mockResolvedValueOnce(connected(['icloud', 'sam@icloud.com']))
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
  mailbox = connected([provider, 'sam@mine.example'])
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  compose()
  expect(await screen.findByText(/^from .*sam@mine\.example$/)).toBeVisible()
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await press('Send')
  expect(post).not.toHaveBeenCalled()
  await press('Yes, send it')
  expect(await screen.findByText(/Sent to ana@rd\.example/)).toBeVisible()
  expect(screen.getByText(new RegExp(where))).toBeVisible()
  expect((post.mock.calls[0]?.[1] as OutgoingEmail).to).toBe('ana@rd.example')
})

it('offers to connect the one you picked, and keeps the draft', async () => {
  localStorage.setItem(MAILBOX_KEY, 'outlook')
  mailbox = connected(['gmail', 'sam@gmail.example'])
  compose()
  expect(await screen.findByRole('button', { name: 'Connect Outlook' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  expect(screen.getByRole('link', { name: /Open in Outlook/ })).toBeVisible()
})

it('sends from the one you choose of several, and remembers it', async () => {
  localStorage.clear()
  mailbox = connected(
    ['gmail', 'sam@gmail.example'],
    ['gmail', 'work@gmail.example'],
    ['icloud', 'sam@icloud.com'],
  )
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  compose()
  expect(await screen.findByRole('radio', { name: /sam@gmail\.example/ })).toBeChecked()
  fireEvent.click(screen.getByRole('radio', { name: /work@gmail\.example/ }))
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await press('Send')
  expect(screen.getByText(/to ana@rd\.example from work@gmail\.example/)).toBeVisible()
  await press('Yes, send it')
  expect(await screen.findByText(/Sent to ana@rd\.example/)).toBeVisible()
  expect((post.mock.calls[0]?.[1] as OutgoingEmail).mailbox).toEqual({
    provider: 'gmail',
    email: 'work@gmail.example',
  })
  cleanup()
  compose()
  expect(await screen.findByRole('radio', { name: /work@gmail\.example/ })).toBeChecked()
})

it('disconnects only the one you press', async () => {
  mailbox = connected(['gmail', 'sam@gmail.example'], ['outlook', 'sam@outlook.example'])
  const remove = vi.spyOn(api, 'delete').mockResolvedValue(undefined)
  show(<MailboxPanel />)
  expect(await screen.findByRole('button', { name: 'Connect another Gmail' })).toBeVisible()
  await press('Disconnect sam@outlook.example')
  await press('Yes, disconnect')
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/mailbox/2'))
  expect(remove).toHaveBeenCalledTimes(1)
})

it('offers Yahoo only where it can be sent from', async () => {
  compose()
  expect(await screen.findByRole('radio', { name: /Yahoo/ })).toBeInTheDocument()
  cleanup()
  mailbox = { providers: ['gmail', 'outlook'], mailboxes: [] }
  compose()
  expect(await screen.findByRole('radio', { name: /Outlook\s*Not connected/ })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: /Yahoo/ })).toBeNull()
  expect(screen.getByRole('radio', { name: /iCloud\s*Opens a draft/ })).toBeInTheDocument()
})

it('holds the other mailboxes back while one is logging in, and forgets an old error', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new ApiError(400, 'wrong_password'))
  show(<MailboxPanel />)
  await press('Connect iCloud')
  type('iCloud address', 'sam@icloud.com')
  type('App password', 'wrong')
  const submit = () => fireEvent.submit(screen.getByLabelText('App password').closest('form')!)
  submit()
  expect(await screen.findByText(/didn’t accept that/)).toBeVisible()
  type('App password', 'abcd-efgh')
  await waitFor(() => expect(screen.queryByText(/didn’t accept that/)).toBeNull())

  post.mockReturnValueOnce(new Promise(() => {}))
  submit()
  expect(await screen.findByText('Checking…')).toBeVisible()
  await press('Connect Yahoo')
  await press('Connect Outlook')
  expect(screen.queryByLabelText('Yahoo address')).toBeNull()
  expect(post).toHaveBeenCalledTimes(2)
})

it('says where the copy is after iCloud did not answer and sending is off', async () => {
  localStorage.setItem(MAILBOX_KEY, 'icloud')
  mailbox = connected(['icloud', 'sam@icloud.com'])
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new TypeError('offline'))
  compose()
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await press('Send')
  await press('Yes, send it')
  expect(await screen.findByText(/JobBear can’t tell if it went out/)).toBeVisible()
  expect((post.mock.calls[0]?.[1] as OutgoingEmail).mailbox).toEqual({
    provider: 'icloud',
    email: 'sam@icloud.com',
  })

  // Disconnected in another tab, and this page finds out.
  mailbox = { ...mailbox, mailboxes: [] }
  await act(() => client.invalidateQueries())
  expect(
    await screen.findByText(/may have gone out\. Look for your copy in your inbox/),
  ).toBeVisible()
})

it('asks to connect again when that mailbox is gone, and doesn’t send from another', async () => {
  localStorage.setItem(MAILBOX_KEY, 'gmail')
  mailbox = connected(['gmail', 'sam@gmail.example'])
  vi.spyOn(api, 'post').mockRejectedValueOnce(new ApiError(409, 'not_connected'))
  compose()
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await press('Send')
  mailbox = connected(['outlook', 'sam@outlook.example'])
  await press('Yes, send it')
  expect(await screen.findByText(/Gmail no longer lets JobBear send/)).toBeVisible()
  expect(await screen.findByRole('button', { name: 'Connect Gmail' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
})

it('does not say which mailbox sent it when a retry went through another one', async () => {
  localStorage.setItem(MAILBOX_KEY, 'gmail')
  mailbox = connected(['gmail', 'sam@gmail.example'])
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new TypeError('offline'))
  compose()
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  await press('Send')
  await press('Yes, send it')
  expect(await screen.findByText(/JobBear can’t tell if it went out/)).toBeVisible()

  // A new one has a new id.
  mailbox = { ...mailbox, mailboxes: [{ id: 2, provider: 'icloud', email: 'sam@icloud.com' }] }
  await act(() => client.invalidateQueries())
  fireEvent.click(await screen.findByRole('radio', { name: /iCloud, connected/ }))
  post.mockResolvedValueOnce({ state: 'SENT' })
  await press('Send')
  await press('Yes, send it')
  expect(await screen.findByText('Sent to ana@rd.example.')).toBeVisible()
  expect(screen.getByText(/the mailbox it went from/)).toBeVisible()
  expect(screen.queryByText(/sam@icloud\.com/)).toBeNull()
  const keys = post.mock.calls.map((call) => (call[1] as OutgoingEmail).request_key)
  expect(new Set(keys).size).toBe(1)
})

it('calls an Outlook address the one you signed in with, which may not be the sender', async () => {
  localStorage.setItem(MAILBOX_KEY, 'outlook')
  mailbox = connected(['outlook', 'a123@school.example'])
  vi.spyOn(api, 'post').mockResolvedValueOnce({ state: 'SENT' })
  compose()
  await waitFor(() => expect(screen.getByLabelText('To')).toHaveValue('ana@rd.example'))
  expect(await screen.findByText('from Outlook, signed in as a123@school.example')).toBeVisible()
  await press('Send')
  await press('Yes, send it')
  expect(await screen.findByText(/replies come to your own inbox/)).toBeVisible()
  expect(screen.getByText('Outlook, signed in as a123@school.example')).toBeVisible()
})
