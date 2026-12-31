import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'

import { api, ApiError } from '../api/client'
import { queryKeys } from '../api/queryKeys'
import { makeApplication } from '../test/fixtures'
import type { OutgoingEmail } from '../types'
import FollowUps from './FollowUps'

const RESUME = { id: 5, name: 'Backend', file_name: 'sam.pdf', is_default: true }

function due(id: number, name: string, address: string | null, more: object = {}) {
  const company = {
    id,
    name,
    domain: null,
    website: null,
    location: null,
    created_at: '2026-12-01T09:00:00Z',
  }
  return {
    application: makeApplication({ id, position: 'Engineer', company }),
    contact: { address, source: address ? 'SAVED' : null, page: null },
    maybe_sent: null,
    ...more,
  }
}

function show(
  rows: unknown[],
  email: string | null = 'sam@gmail.example',
  available = true,
  billing: object = { state: 'pass' },
) {
  vi.spyOn(api, 'get').mockImplementation((path) =>
    Promise.resolve(
      {
        '/follow-ups': rows,
        '/mailbox': {
          providers: available ? ['gmail'] : [],
          mailboxes: email ? [{ id: 1, provider: 'gmail', email }] : [],
        },
        '/resumes': [RESUME],
        '/billing': billing,
        '/account': { email: 'sam@x.example', name: 'Sam Lee', created_at: '2026-12-01T09:00:00Z' },
      }[path],
    ),
  )
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FollowUps />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return client
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const press = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const bodies = (post: { mock: { calls: unknown[][] } }) =>
  post.mock.calls.map((call) => call[1] as OutgoingEmail)

it('sends all of them after one confirmation, and nothing before', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example'), due(2, 'Nimbus', 'hr@nimbus.example')])

  await press(/^Send 2 emails$/)
  expect(screen.getByText('Acme: jobs@acme.example, with sam.pdf')).toBeInTheDocument()
  expect(post).not.toHaveBeenCalled()

  await press(/Yes, send 2 emails/)
  await waitFor(() => expect(screen.getAllByText('Sent')).toHaveLength(2))
  const [first, second] = bodies(post)
  expect(first).toMatchObject({ to: 'jobs@acme.example', resume_id: 5, follow_up: true })
  expect(first!.body).toContain('My resume is attached.')
  expect(first!.body).toMatch(/Sam Lee$/)
  expect(first!.request_key).not.toBe(second!.request_key)
  expect(screen.getByText(/That was all of them/)).toBeInTheDocument()
})

it('two quick clicks send one email', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example')])
  await press(/^Send 1 email$/)
  const yes = screen.getByRole('button', { name: /Yes, send/ })
  fireEvent.click(yes)
  fireEvent.click(yes)
  await screen.findByText('Sent')
  expect(post).toHaveBeenCalledOnce()
})

it('leaves out what you untick, and what has no address', async () => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({ address: 'a@b.example' })
  show([due(1, 'Acme', 'jobs@acme.example'), due(2, 'Nimbus', null)])
  expect(await screen.findByRole('button', { name: /^Send 1 email$/ })).toBeInTheDocument()
  expect(screen.getByText('1 needs an address from you.')).toBeInTheDocument()

  const missing = screen.getAllByLabelText('To')[1]!
  fireEvent.change(missing, { target: { value: 'hr@nimbus.example' } })
  fireEvent.blur(missing)
  expect(screen.getByRole('button', { name: /^Send 2 emails$/ })).toBeInTheDocument()
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith('/applications/2/contact', { address: 'hr@nimbus.example' }),
  )

  fireEvent.click(screen.getByLabelText('Send the email to Acme'))
  expect(screen.getByRole('button', { name: /^Send 1 email$/ })).toBeInTheDocument()
})

it('after a lost connection it tries again under the same key', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValueOnce(new TypeError('offline'))
  post.mockResolvedValueOnce({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example'), due(2, 'Nimbus', 'hr@nimbus.example')])
  await press(/^Send 2 emails$/)
  await press(/Yes, send/)
  // Stops there: the next one would fail too.
  expect(await screen.findByText('1 email without an answer.')).toBeInTheDocument()
  expect(post).toHaveBeenCalledOnce()

  post.mockResolvedValue({ state: 'SENT' })
  await press(/^Send 2 emails$/)
  await press(/Yes, send/)
  await waitFor(() => expect(screen.getAllByText('Sent')).toHaveLength(2))
  const [lost, again] = bodies(post)
  expect(again!.request_key).toBe(lost!.request_key)
})

it('says when nobody knows if it went out, and does not offer to send it again', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({ state: 'UNKNOWN' })
  show([due(1, 'Acme', 'jobs@acme.example')])
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  expect(
    await screen.findByText(/No answer came, so it may have gone out. Look in your Sent folder/),
  ).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument()
})

it('one that may have gone out before starts unticked', async () => {
  show([due(1, 'Acme', 'jobs@acme.example', { maybe_sent: 7 })])
  expect(await screen.findByLabelText('Send the email to Acme')).not.toBeChecked()
  expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument()
})

it('stops and asks to connect again when Google took the permission back', async () => {
  const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(409, 'not_connected'))
  show([due(1, 'Acme', 'jobs@acme.example'), due(2, 'Nimbus', 'hr@nimbus.example')])
  await press(/^Send 2 emails$/)
  await press(/Yes, send/)
  expect(await screen.findByText(/Connect it again/)).toBeInTheDocument()
  expect(post).toHaveBeenCalledOnce()
})

it('takes the resume out of the message when you turn it off', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example')])
  fireEvent.click(await screen.findByLabelText('Attach sam.pdf'))
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  await screen.findByText('Sent')
  const [email] = bodies(post)
  expect(email!.resume_id).toBeNull()
  expect(email!.body).not.toContain('resume')
})

it('without Gmail connected it offers to connect, and can’t send', async () => {
  show([due(1, 'Acme', 'jobs@acme.example')], null)
  expect(await screen.findByRole('button', { name: /Connect Gmail/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument()
})

it('keeps the key when the server broke halfway, and drops it after a clear no', async () => {
  const post = vi.spyOn(api, 'post')
  post.mockRejectedValueOnce(new ApiError(500, 'Internal Server Error'))
  post.mockRejectedValueOnce(new ApiError(502, 'not_sent'))
  post.mockResolvedValueOnce({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example')])
  const again = async () => {
    await press(/^Send 1 email$/)
    await press(/Yes, send/)
  }
  await again()
  expect(await screen.findByText(/JobBear can’t tell if it went out/)).toBeInTheDocument()
  expect(screen.queryByText(/not sent\./)).toBeNull()
  await again()
  expect(await screen.findByText(/Gmail didn’t take it/)).toBeInTheDocument()
  await again()
  await screen.findByText('Sent')
  const keys = bodies(post).map((body) => body.request_key)
  expect(keys[1]).toBe(keys[0])
  expect(keys[2]).not.toBe(keys[0])
})

it('does not promise a reminder for an email that may not have gone out', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({ state: 'UNKNOWN' })
  show([due(1, 'Acme', 'jobs@acme.example')])
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  expect(await screen.findByText(/stay due/)).toBeInTheDocument()
  expect(screen.queryByText(/reminders count from today/)).toBeNull()
})

it('forgets the typed address and asks again when the company changes', async () => {
  const row = due(1, 'Acme', 'jobs@acme.example')
  show([row])
  cleanup()
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FollowUps />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.change(await screen.findByLabelText('To'), { target: { value: 'ana@acme.example' } })
  await press(/^Send 1 email$/)
  const moved = due(1, 'Nimbus', 'hr@nimbus.example')
  act(() => {
    client.setQueryData(queryKeys.followUps.all, [
      { ...moved, application: { ...moved.application, company_id: 99 } },
    ])
  })
  expect(await screen.findByDisplayValue('hr@nimbus.example')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Yes, send/ })).toBeNull()
})

it('unticks one that may have gone out before, and sends it only if you tick it again', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new ApiError(409, { reason: 'maybe_sent', email_id: 7 }))
  post.mockResolvedValueOnce({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example')])
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  expect(await screen.findByText(/may have gone out/)).toBeInTheDocument()
  const box = screen.getByLabelText('Send the email to Acme')
  expect(box).not.toBeChecked()
  fireEvent.click(box)
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  await screen.findByText('Sent')
  expect(bodies(post).map((body) => body.after_email)).toEqual([null, 7])
})

it('unticks one you had ticked when a newer email to them turns up', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ state: 'SENT' })
  const client = show([due(1, 'Acme', 'jobs@acme.example', { maybe_sent: 7 })])
  const box = await screen.findByLabelText('Send the email to Acme')
  fireEvent.click(box)
  expect(box).toBeChecked()

  act(() => {
    client.setQueryData(queryKeys.followUps.all, [
      due(1, 'Acme', 'jobs@acme.example', { maybe_sent: 8 }),
    ])
  })
  await waitFor(() => expect(box).not.toBeChecked())
  expect(screen.getByText(/An earlier try may have gone out/)).toBeInTheDocument()

  fireEvent.click(box)
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  await screen.findByText('Sent')
  expect(bodies(post).map((body) => body.after_email)).toEqual([8])
})

it('asks about an older email when the one it knew of turns out not to have gone out', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockRejectedValueOnce(new ApiError(409, { reason: 'maybe_sent', email_id: 8 }))
  post.mockResolvedValueOnce({ state: 'SENT' })
  show([due(1, 'Acme', 'jobs@acme.example', { maybe_sent: 9 })])
  const box = await screen.findByLabelText('Send the email to Acme')
  fireEvent.click(box)
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  await waitFor(() => expect(box).not.toBeChecked())

  fireEvent.click(box)
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  await screen.findByText('Sent')
  expect(bodies(post).map((body) => body.after_email)).toEqual([9, 8])
})

it('without a pass the drafts show, and sending offers the free days or a pass', async () => {
  show([due(1, 'Acme', 'jobs@acme.example')], 'sam@gmail.example', true, {
    state: 'free',
    can_start_trial: true,
  })
  expect(await screen.findByRole('button', { name: 'Start my 7 free days' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'See passes' })).toHaveAttribute(
    'href',
    '/settings?tab=billing',
  )
  expect(screen.getByDisplayValue('jobs@acme.example')).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Send/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Connect Gmail' })).not.toBeInTheDocument()
})

it('stops at the first one when the pass ended meanwhile', async () => {
  const message = 'Sending from JobBear needs a pass.'
  const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(402, message))
  show([due(1, 'Acme', 'jobs@acme.example'), due(2, 'Nimbus', 'hr@nimbus.example')])
  await press(/^Send 2 emails$/)
  await press(/Yes, send/)
  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(post).toHaveBeenCalledOnce()
})

it('points to the Sent folder when sending turned off after a lost answer', async () => {
  vi.spyOn(api, 'post').mockRejectedValueOnce(new TypeError('offline'))
  const client = show([due(1, 'Acme', 'jobs@acme.example')])
  await press(/^Send 1 email$/)
  await press(/Yes, send/)
  expect(await screen.findByText(/Send it again to find out/)).toBeInTheDocument()
  act(() => client.setQueryData(queryKeys.billing.all, { state: 'paused' }))
  expect(await screen.findByText(/may have gone out. Look in your Sent folder/)).toBeVisible()
  expect(screen.queryByText(/Send it again/)).not.toBeInTheDocument()
})

const copied = () => {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue()
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
  return writeText
}

it('copies one prompt for every company without an address', async () => {
  const writeText = copied()
  show([due(1, 'Acme', null), due(2, 'Nimbus', null), due(3, 'Orchard', 'hr@orchard.example')])
  await press(/^Copy AI prompt to find all 2 emails$/)
  expect(await screen.findByText(/Paste it into ChatGPT, Claude/)).toBeInTheDocument()
  const [prompt] = writeText.mock.calls[0]!
  expect(prompt).toContain('Company: Acme')
  expect(prompt).toContain('Company: Nimbus')
  expect(prompt).not.toContain('Orchard')
  vi.unstubAllGlobals()
})

it('a company without an email is left out, for all its applications, until you undo it', async () => {
  const answer = (none_exists: boolean) => ({
    address: null,
    source: null,
    page: null,
    none_exists,
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue(answer(true))
  const remove = vi.spyOn(api, 'delete').mockResolvedValue(answer(false))
  const [one, two] = [due(1, 'Acme', null), due(2, 'Acme', null)]
  const sameCompany = (row: typeof one) => ({
    ...row,
    application: { ...row.application, company_id: 1 },
  })
  show([sameCompany(one), sameCompany(two)])
  fireEvent.click((await screen.findAllByRole('button', { name: 'They have no email' }))[0]!)

  expect(await screen.findAllByText(/No email at Acme/)).toHaveLength(2)
  expect(post).toHaveBeenCalledExactlyOnceWith('/applications/1/contact/none')
  expect(screen.queryByLabelText('To')).toBeNull()

  fireEvent.click(screen.getAllByRole('button', { name: 'Undo' })[1]!)
  await waitFor(() => expect(screen.getAllByLabelText('To')).toHaveLength(2))
  expect(remove).toHaveBeenCalledExactlyOnceWith('/applications/2/contact/none')
})

it('shows no send bar while there is nothing to send', async () => {
  show([due(1, 'Acme', null)])
  await screen.findByLabelText('To')
  expect(screen.queryByText(/ready to send/)).toBeNull()
  expect(screen.queryByText(/needs an address from you/)).toBeNull()
})

const SENT = {
  id: 7,
  application_id: 1,
  company: 'Acme',
  position: 'Engineer',
  to: 'jobs@acme.example',
  subject: 'Following up',
  sent_at: '2026-12-10T10:00:00Z',
  sure: true,
  reply: null,
}
/** At a company of its own: the fixture gives every application the same one. */
const elsewhere = due(2, 'Nimbus', null)
elsewhere.application.company_id = 2
const NONE = { address: null, source: null, page: null, none_exists: true }

/** The same page, with one email in the list below. */
function showWithSent(rows: unknown[]) {
  const client = show(rows)
  const others = vi.mocked(api.get).getMockImplementation()!
  let sent = [SENT]
  vi.spyOn(api, 'get').mockImplementation((path, options) =>
    path === '/sent-emails' ? Promise.resolve(sent) : others(path, options),
  )
  vi.spyOn(api, 'delete').mockImplementation(() => {
    sent = []
    return Promise.resolve(undefined)
  })
  return client
}
const removeSent = async () => {
  await press(/Remove the email to Acme/)
  await press(/Yes, remove it/)
  await waitFor(() => expect(screen.queryByText('Emails you sent')).toBeNull())
}

it('keeps the undo of a company without email when you remove a sent one', async () => {
  vi.spyOn(api, 'post').mockResolvedValue(NONE)
  showWithSent([due(1, 'Acme', 'jobs@acme.example'), elsewhere])
  await press(/They have no email/)
  expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus())
  await removeSent()
  expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  expect(vi.mocked(api.get).mock.calls.filter(([path]) => path === '/follow-ups')).toHaveLength(1)
})

it('asks again before sending when you remove a sent email', async () => {
  const post = vi.spyOn(api, 'post')
  showWithSent([due(1, 'Acme', 'jobs@acme.example')])
  await screen.findByRole('button', { name: /Remove the email to Acme/ })
  await press(/^Send 1 email$/)
  expect(screen.getByRole('button', { name: /Yes, send/ })).toBeInTheDocument()
  await removeSent()
  expect(screen.queryByRole('button', { name: /Yes, send/ })).toBeNull()
  expect(post).not.toHaveBeenCalled()
})

it('starts the next visit without the companies that have no email', async () => {
  vi.spyOn(api, 'post').mockResolvedValue(NONE)
  const client = show([due(1, 'Acme', 'jobs@acme.example'), elsewhere])
  await press(/They have no email/)
  await screen.findByRole('button', { name: 'Undo' })
  cleanup()
  // Nimbus had no address, so its card had the button.
  expect(client.getQueryData(queryKeys.followUps.all)).toMatchObject([{ application: { id: 1 } }])
  expect(client.getQueryState(queryKeys.followUps.all)?.isInvalidated).toBe(true)
})

it('keeps the email open while you clear its address to type another', async () => {
  show([due(1, 'Acme', 'jobs@acme.example')])
  fireEvent.change(await screen.findByLabelText('To'), { target: { value: '' } })
  expect(screen.getByText(/wanted to check in/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'They have no email' })).toBeNull()
})
